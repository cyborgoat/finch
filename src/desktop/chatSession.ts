import { useCallback, useMemo, useSyncExternalStore } from "react"
import { Channel } from "@tauri-apps/api/core"
import { confirm } from "@tauri-apps/plugin-dialog"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  call,
  client,
  providerMessage,
  report,
  useText,
  type Mention,
  type Activity,
  type ChatTurn,
  type ChatDelta,
  type Config,
} from "./api"

import { restoreTabs, saveTabs, withoutTab, type TabState } from "./chatTabs"
import { focusFor, proposals, validTargets, type Origin } from "./proposals"

export type Review = {
  origin: Origin
  decisions: Record<string, "accepted" | "rejected">
}

type Live = ChatTurn & { thread: string; retry?: string }
type Session = {
  tabs?: TabState
  drafts: Record<string, string>
  mentions?: Record<string, Mention[]>
  activity?: Record<string, Activity[]>
  live?: Live
  reviews?: Record<string, Review>
}

// Query observers batch updates. Subscribe synchronously for controlled input
// so pressing Enter immediately after editing sends the visible text.
const empty: Session = { drafts: {} }
client.setQueryDefaults(["chat-session"], { gcTime: Infinity })

// Keep drafts and the in-flight turn available while switching views. Only saved
// conversations go to SQLite. Every IPC channel belongs to exactly one request.
export function useChats(id: string, updated: number) {
  const t = useText()
  const key = ["chat", id]
  const sessionKey = ["chat-session", id]
  const listKey = [...key, "threads"]
  const subscribe = useCallback(
    (notify: () => void) =>
      client.getQueryCache().subscribe((event) => {
        const [scope, recording] = event.query.queryKey
        if (
          event.type === "updated" &&
          scope === "chat-session" &&
          recording === id
        )
          notify()
      }),
    [id],
  )
  const session = useSyncExternalStore(
    subscribe,
    () => client.getQueryData<Session>(sessionKey) ?? empty,
  )
  function patch(update: (s: Session) => Session) {
    // Do not resurrect a deleted recording when an in-flight request settles.
    if (!client.getQueryData(sessionKey) && !client.getQueryData(listKey))
      return
    const previous = client.getQueryData<Session>(sessionKey)
    const next = update(previous ?? empty)
    client.setQueryData(sessionKey, next)
    if (next.tabs && next.tabs !== previous?.tabs) saveTabs(id, next.tabs)
  }
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => call("chat_threads", { id }),
  })
  const threads = list.data ?? []
  const tabs = useMemo(
    () => session.tabs ?? restoreTabs(id, list.data ?? []),
    [id, list.data, session.tabs],
  )
  const thread = tabs.active
  const history = useQuery({
    queryKey: [...key, "turns", thread, updated],
    queryFn: () => call("chat_messages", { id, thread }),
    enabled: !!thread,
  })
  function select(active: string) {
    if (!list.data) return
    if (active === thread) return
    const ids = tabs.ids.includes(active)
      ? tabs.ids
      : tabs.ids.length === 1 &&
          !thread &&
          !session.drafts[""] &&
          !session.mentions?.[""]?.length
        ? [active]
        : [...tabs.ids, active]
    patch((s) => ({ ...s, tabs: { ids, active } }))
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= tabs.ids.length) return
    const ids = [...tabs.ids]
    ids.splice(to, 0, ...ids.splice(from, 1))
    patch((s) => ({ ...s, tabs: { ids, active: tabs.active } }))
  }
  function forget(target: string) {
    patch((s) => {
      const drafts = { ...s.drafts }
      delete drafts[target]
      const mentions = { ...s.mentions }
      delete mentions[target]
      return {
        ...s,
        drafts,
        mentions,
        tabs: withoutTab(s.tabs ?? tabs, target),
      }
    })
  }
  async function close(target: string) {
    if (
      (session.drafts[target]?.trim() || session.mentions?.[target]?.length) &&
      !(await confirm(
        t("Discard this unsent message?", "丢弃这条未发送的消息？"),
        { kind: "warning" },
      ))
    )
      return
    forget(target)
  }
  function draft(text: string, mentions?: Mention[]) {
    patch((s) => ({
      ...s,
      drafts: { ...s.drafts, [thread]: text },
      ...(mentions && { mentions: { ...s.mentions, [thread]: mentions } }),
    }))
  }
  const refresh = () => client.invalidateQueries({ queryKey: listKey })
  async function rename(thread: string, title: string) {
    await call("rename_chat", { id, thread, title })
    await refresh()
  }
  async function remove(thread: string) {
    if (
      !(await confirm(
        t("Delete this chat and all its messages?", "删除此对话及其全部消息？"),
        { kind: "warning" },
      ))
    )
      return
    await call("delete_chat", { id, thread })
    forget(thread)
    client.removeQueries({ queryKey: [...key, "turns", thread] })
    await refresh()
  }

  const ask = useMutation({
    mutationKey: ["ask-chat", id],
    // Let Rust reach loopback models offline or report a network error immediately.
    networkMode: "always",
    mutationFn: async ({
      question,
      profile,
      previous,
      origin,
      typed,
      mentions,
      onStart,
    }: {
      question: string
      profile: Config
      previous?: Pick<ChatTurn, "id" | "status">
      origin: Origin
      typed: string
      mentions: Mention[]
      onStart?: () => void
    }) => {
      const retry = previous?.status === "complete" ? undefined : previous?.id
      const request = crypto.randomUUID()
      // The backend uses the first request ID as the new thread ID.
      const target = thread || request
      const live: Live = {
        thread: target,
        id: request,
        question,
        mentions,
        model: profile.model,
        status: "running",
        created: Date.now(),
        answer: "",
        thinking: "",
        stale: false,
        error: null,
        retry,
      }
      // Keep the draft and blank tab intact until SQLite accepts the turn.
      let started = false
      function start() {
        if (started) return
        started = true
        onStart?.()
        patch((s) => {
          const current = s.tabs ?? tabs
          const drafts = { ...s.drafts }
          const refs = { ...s.mentions }
          if (
            !previous &&
            drafts[thread] === typed &&
            JSON.stringify(refs[thread] ?? []) === JSON.stringify(mentions)
          ) {
            delete drafts[thread]
            delete refs[thread]
          }
          if (!thread && refs[""]) {
            refs[target] = refs[""]
            delete refs[""]
          }
          if (!thread && drafts[""]) {
            drafts[target] = drafts[""]
            delete drafts[""]
          }
          return {
            ...s,
            tabs: thread
              ? current
              : {
                  ids: current.ids.map((item) => item || target),
                  active: current.active || target,
                },
            live,
            mentions: refs,
            drafts,
          }
        })
        void refresh()
      }
      // Providers can send several tokens per frame. Commit them together and
      // flush before refreshing history, even if the window is in the background.
      let frame: number | undefined
      let pending = { thinking: "", answer: "" }
      function flush() {
        frame = undefined
        const { thinking, answer } = pending
        if (!thinking && !answer) return
        pending = { thinking: "", answer: "" }
        patch((s) =>
          s.live?.id === request
            ? {
                ...s,
                live: {
                  ...s.live,
                  thinking: s.live.thinking + thinking,
                  answer: s.live.answer + answer,
                },
              }
            : s,
        )
      }
      let canReplace = false
      const delta = new Channel<ChatDelta>((chunk) => {
        if (chunk.kind === "start") return start()
        if (chunk.kind === "activity") {
          if (chunk.text.action === "answer")
            canReplace = !!chunk.text.can_replace_focus
          patch((s) => {
            if (s.live?.id !== request) return s
            const steps = [...(s.activity?.[request] ?? [])]
            if (
              chunk.text.action === "review_recording" &&
              steps.at(-1)?.action === chunk.text.action
            )
              steps.pop()
            steps.push(chunk.text)
            return { ...s, activity: { ...s.activity, [request]: steps } }
          })
          return
        }
        if (!chunk.text) return
        pending[chunk.kind] += chunk.text
        frame ??= requestAnimationFrame(flush)
      })
      try {
        await call("ask_chat", {
          ask: {
            id,
            thread,
            request,
            question,
            profile,
            retry,
            mentions: mentions.map((m) => m.id),
            recap: !!origin.recap,
            explicit_focus: !!origin.explicitFocus,
            scope: origin.scope,
            focus: focusFor(origin),
          },
          delta,
        })
        start()
        flush()
        const current = client.getQueryData<Session>(sessionKey)?.live
        const changes = current?.id === request && proposals(current.answer)
        if (
          changes &&
          (canReplace || changes.every((c) => c.target !== "note")) &&
          validTargets(changes, origin)
        ) {
          patch((s) => ({
            ...s,
            reviews: { ...s.reviews, [request]: { origin, decisions: {} } },
          }))
        }
      } finally {
        if (frame !== undefined) cancelAnimationFrame(frame)
        flush()
        await Promise.all([
          refresh(),
          client.invalidateQueries({ queryKey: [...key, "turns", target] }),
        ])
        if (started) patch((s) => ({ ...s, live: undefined }))
      }
    },
    onError: (error) => report(providerMessage(String(error), t)),
  })
  const live = session.live
  const turns = (history.data ?? []).filter(
    (turn) => turn.id !== live?.id && turn.id !== live?.retry,
  )
  if (live?.thread === thread) turns.push(live)
  return {
    threads,
    tabs: tabs.ids,
    thread,
    live,
    move,
    close,
    hasDraft: (id: string) =>
      !!session.drafts[id]?.trim() || !!session.mentions?.[id]?.length,
    initializing: !list.data,
    creating: ask.isPending && !live,
    select,
    rename,
    remove,
    turns: turns.map((turn) => ({
      ...turn,
      activity: session.activity?.[turn.id],
    })),
    mentions: session.mentions?.[thread] ?? [],
    reviews: session.reviews,
    decide: (id: string, target: string, decision: "accepted" | "rejected") =>
      patch((s) => {
        const review = s.reviews?.[id]
        if (!review) return s
        return {
          ...s,
          reviews: {
            ...s.reviews,
            [id]: {
              ...review,
              decisions: { ...review.decisions, [target]: decision },
            },
          },
        }
      }),
    draft,
    text: session.drafts[thread] ?? "",
    loading: list.isLoading || (history.isLoading && live?.thread !== thread),
    error: list.error || history.error,
    reload: () => void client.invalidateQueries({ queryKey: key }),
    busy: !!live || ask.isPending,
    answering: live?.thread === thread,
    other: live && live.thread !== thread ? live.thread : undefined,
    send: ask.mutate,
    stop: () =>
      live && void call("stop_chat", { id, request: live.id }).catch(report),
  }
}
