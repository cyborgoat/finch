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
  type RecordingData,
} from "./api"

import {
  commitTab,
  newTab,
  restoreTabs,
  saveTabs,
  unsaved,
  withoutTab,
  type Draft,
  type TabState,
} from "./chatTabs"
import {
  correctionBatch,
  validatedCorrections,
  appendConfirmed,
  updateVerdicts,
  pendingContext,
  freezeChoices,
  type QuickReview,
  focusFor,
  proposals,
  validTargets,
  type Origin,
} from "./proposals"

export type Review = {
  origin: Origin
  quick?: QuickReview
  decisions: Record<string, "accepted" | "rejected">
}

type Live = ChatTurn & {
  thread: string
  retry?: string
  stopping?: boolean
  confirming?: boolean
  settled?: boolean
}
type Send = {
  question: string
  profile: Config
  previous?: Pick<ChatTurn, "id" | "status">
  preserveReview?: boolean
  origin: Origin
  mentions: Mention[]
}
type Session = {
  tabs?: TabState
  drafts: Record<string, Draft>
  starting?: string
  preparing?: { request: string; stopping?: boolean }
  live?: Live
  checking?: string
  turns: Record<
    string,
    {
      thread: string
      context: Omit<Origin, "record">
      activity?: Activity[]
      contextError?: string
      review?: Review
    }
  >
}

// Query observers batch updates. Subscribe synchronously for controlled input
// so pressing Enter immediately after editing sends the visible text.
const empty: Session = { drafts: {}, turns: {} }
client.setQueryDefaults(["chat-session"], { gcTime: Infinity })

// Keep drafts and the in-flight turn available while switching views. Only saved
// conversations go to SQLite. Every IPC channel belongs to exactly one request.
export function useChats(
  record: RecordingData,
  updated: number,
  profile?: Config,
) {
  const id = record.id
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
    enabled: !unsaved(thread),
    placeholderData: (data, previous) =>
      previous?.queryKey[1] === id && previous.queryKey[3] === thread
        ? data?.map((turn) => ({ ...turn, stale: true }))
        : undefined,
  })
  // Only restore actionable local batches when the saved snapshot still matches.
  const restored = useMemo(() => {
    const turns: Session["turns"] = {}
    for (const turn of history.data ?? []) {
      if (!turn.spelling || turn.stale || turn.status !== "complete") continue
      const edits = correctionBatch(turn.answer, record)
      if (!edits) continue
      const discarded = Object.fromEntries(
        (turn.discarded ?? []).map((key) => [key, true as const]),
      )
      const quick = updateVerdicts(
        { edits, verdicts: {}, discarded },
        turn.spelling.verdicts,
      )
      const context = { scope: "transcript" as const, proofread: true }
      turns[turn.id] = {
        thread,
        context,
        review: { origin: { ...context, record }, quick, decisions: {} },
      }
    }
    return turns
  }, [history.data, record, thread])
  const composer = session.drafts[thread] ?? {}
  function hasDraft(id: string) {
    const d = session.drafts[id]
    return !!(d?.text?.trim() || d?.mentions?.length || d?.intent)
  }
  function select(active: string) {
    if (!list.data || active === thread) return
    patch((s) => {
      const current = s.tabs ?? tabs
      const ids = current.ids.includes(active)
        ? current.ids
        : [...current.ids, active]
      return { ...s, tabs: { ids, active } }
    })
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= tabs.ids.length) return
    const ids = [...tabs.ids]
    ids.splice(to, 0, ...ids.splice(from, 1))
    patch((s) => ({ ...s, tabs: { ids, active: tabs.active } }))
  }
  function forget(target: string, deleted = false) {
    patch((s) => {
      const drafts = { ...s.drafts }
      delete drafts[target]
      const turns = deleted
        ? Object.fromEntries(
            Object.entries(s.turns).filter(
              ([, turn]) => turn.thread !== target,
            ),
          )
        : s.turns
      return {
        ...s,
        drafts,
        turns,
        tabs: withoutTab(s.tabs ?? tabs, target),
      }
    })
  }
  async function close(target: string) {
    if (
      hasDraft(target) &&
      !(await confirm(
        t("Discard this unsent message?", "丢弃这条未发送的消息？"),
        {
          kind: "warning",
          okLabel: t("Discard", "丢弃"),
          cancelLabel: t("Cancel", "取消"),
        },
      ))
    )
      return
    forget(target)
  }
  function edit(change: Draft) {
    patch((s) => ({
      ...s,
      tabs: s.tabs ?? tabs,
      drafts: { ...s.drafts, [thread]: { ...s.drafts[thread], ...change } },
    }))
  }
  function draft(text: string, mentions?: Mention[]) {
    edit({ text, ...(mentions && { mentions }) })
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
        {
          kind: "warning",
          okLabel: t("Delete chat", "删除对话"),
          cancelLabel: t("Cancel", "取消"),
        },
      ))
    )
      return
    if (
      session.checking &&
      session.turns[session.checking]?.thread === thread
    ) {
      await call("stop_chat", { id, request: session.checking })
    }
    await call("delete_chat", { id, thread })
    forget(thread, true)
    client.removeQueries({ queryKey: [...key, "turns", thread] })
    await refresh()
  }

  function markStopping(
    s: Session,
    request: string,
    stopping: boolean,
  ): Session {
    if (s.preparing?.request === request)
      return { ...s, preparing: { request, stopping } }
    if (s.live?.id !== request) return s
    const live = { ...s.live, stopping }
    const turn = s.turns[request]
    const review = turn?.review
    if (!review?.quick) return { ...s, live }
    const quick = { ...review.quick, stopped: stopping }
    return {
      ...s,
      live,
      turns: {
        ...s.turns,
        [request]: { ...turn, review: { ...review, quick } },
      },
    }
  }
  function cancelRequest(request: string) {
    void call("stop_chat", { id, request }).catch((error) => {
      patch((s) => markStopping(s, request, false))
      report(error)
    })
  }

  function extendReview(
    extension: Extract<ChatDelta, { kind: "extend" }>["text"],
  ) {
    return confirm(
      t(
        (extension.waiting
          ? "The model has been busy for "
          : "No new spelling results or model output for ") +
          (extension.minutes === 1
            ? "1 minute. "
            : extension.minutes + " minutes. ") +
          (extension.remaining === 1
            ? "1 match is still unchecked."
            : extension.remaining + " matches are still unchecked.") +
          " Continue? Stopping keeps the results so far.",
        (extension.waiting ? "模型已忙碌 " : "模型已连续 ") +
          extension.minutes +
          (extension.waiting ? " 分钟。" : " 分钟没有新输出或拼写结果。") +
          "还有 " +
          extension.remaining +
          " 处匹配未检查。是否继续？停止后会保留已有结果。",
      ),
      {
        title: t("Spelling check", "拼写检查") + " · " + record.title,
        okLabel: extension.waiting
          ? t("Keep waiting", "继续等待")
          : t("Continue checking", "继续检查"),
        cancelLabel: t("Stop checking", "停止检查"),
      },
    )
  }

  async function checkContext(request: string) {
    const state = client.getQueryData<Session>(sessionKey)
    const turn = state?.turns[request] ?? restored[request]
    if (!profile || state?.checking || !turn?.review?.quick) return
    const candidates = pendingContext(turn.review.quick)
    if (!candidates.length) return
    patch((s) => ({
      ...s,
      checking: request,
      turns: { ...s.turns, [request]: { ...turn, contextError: undefined } },
    }))
    const delta = new Channel<ChatDelta>((chunk) => {
      if (chunk.kind === "extend") {
        void extendReview(chunk.text)
          .catch(() => false)
          .then((approved) =>
            call("confirm_chat_review", { token: chunk.text.token, approved }),
          )
          .catch(() => cancelRequest(request))
      }
      if (chunk.kind !== "decisions") return
      patch((s) => {
        const entry = s.turns[request]
        const review = entry?.review
        if (s.checking !== request || !review?.quick) return s
        const quick = updateVerdicts(review.quick, chunk.text)
        return {
          ...s,
          turns: {
            ...s.turns,
            [request]: { ...entry, review: { ...review, quick } },
          },
        }
      })
    })
    let error: string | undefined
    try {
      await call("review_spelling_context", {
        id,
        request,
        profile,
        candidates,
        delta,
      })
    } catch (e) {
      error = String(e)
    } finally {
      patch((s) => {
        if (s.checking !== request) return s
        const entry = s.turns[request]
        return {
          ...s,
          checking: undefined,
          turns: entry
            ? { ...s.turns, [request]: { ...entry, contextError: error } }
            : s.turns,
        }
      })
      void client.invalidateQueries({
        queryKey: [...key, "turns", turn.thread],
      })
    }
  }

  const ask = useMutation({
    mutationKey: ["ask-chat", id],
    // Let Rust reach loopback models offline or report a network error immediately.
    networkMode: "always",
    mutationFn: async ({
      question,
      profile,
      previous,
      preserveReview,
      origin,
      mentions,
      source,
      submitted,
      request,
    }: Send & { request: string; source: string; submitted: Draft }) => {
      const retry =
        preserveReview || previous?.status === "complete"
          ? undefined
          : previous?.id
      // The backend uses the first request ID as the new thread ID.
      const target = unsaved(source) ? request : source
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
        patch((s) => {
          const drafts = { ...s.drafts }
          const remaining = { ...drafts[source] }
          if (!previous) {
            if (remaining.text === submitted.text) delete remaining.text
            if (remaining.mentions === submitted.mentions)
              delete remaining.mentions
            if (remaining.intent === submitted.intent) delete remaining.intent
          }
          delete drafts[source]
          drafts[target] = remaining
          // Retain only the request context for retry. Full snapshots are for edit reviews.
          const { scope, note, row, segment, recap, explicitFocus, timestamp } =
            origin
          const context = {
            scope,
            proofread: origin.proofread,
            newNote: origin.newNote,
            note,
            row,
            segment,
            timestamp,
            recap,
            explicitFocus,
          }
          return {
            ...s,
            preparing: undefined,
            tabs: commitTab(s.tabs ?? tabs, source, target),
            starting: undefined,
            live: s.preparing?.stopping ? { ...live, stopping: true } : live,
            drafts,
            turns: { ...s.turns, [request]: { thread: target, context } },
          }
        })
        // Stop can reach Rust before the request has registered its token.
        if (client.getQueryData<Session>(sessionKey)?.live?.stopping)
          cancelRequest(request)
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
      let scanning = false
      const canReview =
        !origin.timestamp &&
        !origin.recap &&
        !origin.explicitFocus &&
        !origin.newNote &&
        !mentions.length &&
        (origin.scope === "transcript" || origin.scope === "all")
      const delta = new Channel<ChatDelta>((chunk) => {
        if (chunk.kind === "start") return start()
        if (chunk.kind === "confirm" || chunk.kind === "extend") {
          const extension = chunk.kind === "extend" ? chunk.text : undefined
          const token = chunk.kind === "confirm" ? chunk.text : chunk.text.token
          const active = () => {
            const live = client.getQueryData<Session>(sessionKey)?.live
            return live?.id === request && !live.stopping
          }
          if (!active()) {
            void call("confirm_chat_review", {
              token,
              approved: false,
            }).catch(() => call("stop_chat", { id, request }))
            return
          }
          const confirming = (value: boolean) =>
            patch((s) =>
              s.live?.id === request
                ? { ...s, live: { ...s.live, confirming: value } }
                : s,
            )
          confirming(true)
          const prompt = extension
            ? extendReview(extension)
            : confirm(
                t(
                  "I couldn’t find enough information in the relevant passages. Check all selected sources? This may take a while.",
                  "在相关段落中没有找到足够的信息。要检查全部已选来源吗？这可能需要一些时间。",
                ),
                {
                  okLabel: t("Check all selected sources", "检查全部已选来源"),
                  cancelLabel: t("Cancel", "取消"),
                },
              )
          void prompt
            .catch(() => false)
            .then((approved) => {
              confirming(false)
              return call("confirm_chat_review", {
                token,
                approved: approved && active(),
              })
            })
            .catch(() => call("stop_chat", { id, request }))
          return
        }
        if (chunk.kind === "suggestions" || chunk.kind === "decisions") {
          if (!scanning || !canReview) return
          patch((s) => {
            const turn = s.turns[request]
            if (
              s.live?.id !== request ||
              s.live.stopping ||
              !turn ||
              turn.review?.decisions.batch
            )
              return s
            let review = turn.review
            if (chunk.kind === "suggestions") {
              const edits = validatedCorrections(chunk.text, origin.record)
              if (!edits) return s
              if (review && !review.quick) return s
              review = review?.quick
                ? { ...review, quick: appendConfirmed(review.quick, edits) }
                : { origin, decisions: {}, quick: { edits, verdicts: {} } }
            } else {
              if (!review?.quick) return s
              review = {
                ...review,
                quick: updateVerdicts(review.quick, chunk.text),
              }
            }
            return {
              ...s,
              turns: { ...s.turns, [request]: { ...turn, review } },
            }
          })
          return
        }
        if (chunk.kind === "activity") {
          if (chunk.text.action === "proofread") scanning = true
          if (chunk.text.action === "answer")
            canReplace = !!chunk.text.can_replace_focus
          const retrying = ["retry_answer", "select", "deep"].includes(
            chunk.text.action,
          )
          if (retrying) pending = { thinking: "", answer: "" }
          patch((s) => {
            if (s.live?.id !== request || s.live.stopping) return s
            const turn = s.turns[request]
            const steps = [...(turn.activity ?? [])]
            if (
              ["review_recording", "proofread", "classify"].includes(
                chunk.text.action,
              ) &&
              steps.at(-1)?.action === chunk.text.action
            ) {
              const previous = steps.at(-1)!
              if (
                previous.total === chunk.text.total &&
                previous.count === chunk.text.count
              )
                return s
              steps[steps.length - 1] = chunk.text
            } else steps.push(chunk.text)
            return {
              ...s,
              live: retrying ? { ...s.live, thinking: "", answer: "" } : s.live,
              turns: { ...s.turns, [request]: { ...turn, activity: steps } },
            }
          })
          return
        }
        if (
          !chunk.text ||
          client.getQueryData<Session>(sessionKey)?.live?.stopping
        )
          return
        pending[chunk.kind] += chunk.text
        frame ??= requestAnimationFrame(flush)
      })
      try {
        await call("ask_chat", {
          ask: {
            id,
            thread: unsaved(source) ? "" : source,
            request,
            question,
            profile,
            retry,
            mentions: mentions.map((m) => m.id),
            recap: !!origin.recap,
            proofread: !!origin.proofread,
            new_note: !!origin.newNote,
            explicit_focus: !!origin.explicitFocus,
            timestamp: origin.timestamp,
            scope: origin.scope,
            focus: focusFor(origin),
          },
          delta,
        })
        start()
        flush()
        // Do not recreate the review when the persisted answer arrives.
        const state = client.getQueryData<Session>(sessionKey)
        if (
          state?.live?.id !== request ||
          state.live.stopping ||
          state.turns[request]?.review?.quick
        )
          return
        const answer = state.live.answer
        const batch =
          scanning && canReview && correctionBatch(answer, origin.record)
        const changes = !scanning && proposals(answer)
        if (
          batch ||
          (changes &&
            (canReplace ||
              changes.every(
                (c) => c.target !== "note" && c.target !== "transcript",
              )) &&
            validTargets(changes, origin))
        ) {
          patch((s) => ({
            ...s,
            turns: {
              ...s.turns,
              [request]: {
                ...s.turns[request],
                review: { origin, decisions: {} },
              },
            },
          }))
        }
      } catch (error) {
        if (String(error) !== "Cancelled") throw error
      } finally {
        if (frame !== undefined) cancelAnimationFrame(frame)
        flush()
        patch((s) =>
          s.live?.id === request
            ? { ...s, live: { ...s.live, settled: true } }
            : s,
        )
        try {
          await Promise.all([
            refresh(),
            client.invalidateQueries({ queryKey: [...key, "turns", target] }),
          ])
        } finally {
          // A failed history refresh must never keep the composer locked.
          patch((s) => {
            if (!started)
              return { ...s, starting: undefined, preparing: undefined }
            if (s.live?.id !== request) return s
            return { ...s, live: undefined }
          })
        }
      }
    },
    onError: (error) => report(providerMessage(String(error), t)),
  })
  const recording = id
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
    preparing: session.starting === thread && !!session.preparing,
    stopping: session.preparing?.stopping || live?.stopping,
    move,
    close,
    hasDraft,
    compose: (draft: Draft) => {
      if (!hasDraft(thread) && !session.starting)
        return edit({ ...draft, mentions: [] })
      const active = newTab()
      patch((s) => ({
        ...s,
        tabs: { active, ids: [...(s.tabs ?? tabs).ids, active] },
        drafts: { ...s.drafts, [active]: draft },
      }))
    },
    initializing: !list.data,
    starting: session.starting,
    select,
    rename,
    remove,
    turns: turns.map((turn) => ({
      ...turn,
      activity: session.turns[turn.id]?.activity,
    })),
    mentions: composer.mentions ?? [],
    context: (turn: string) => (session.turns[turn] ?? restored[turn])?.context,
    review: (turn: string) => (session.turns[turn] ?? restored[turn])?.review,
    contextError: (request: string) => session.turns[request]?.contextError,
    checkContext: profile ? checkContext : undefined,
    checking: session.checking,
    stopContext: cancelRequest,
    // Merge a committed selection into the latest review. More candidates
    // may have arrived between pressing Apply and the database commit.
    applied: (
      request: string,
      keys: string[],
      revision: string | undefined,
      undone: boolean,
    ) => {
      void call("chat_decision", {
        id: recording,
        request,
        keys,
        decision: undone ? "undone" : "accepted",
      }).catch(report)
      patch((s) => {
        const turn = s.turns[request] ?? restored[request],
          review = turn?.review
        if (!review?.quick) return s
        const applied = { ...review.quick.applied }
        for (const key of keys) {
          if (undone) delete applied[key]
          else applied[key] = true
        }
        const quick = { ...review.quick, revision, applied }
        return {
          ...s,
          turns: {
            ...s.turns,
            [request]: { ...turn, review: { ...review, quick } },
          },
        }
      })
    },
    decide: (
      id: string,
      target: string | string[],
      decision: "accepted" | "rejected" | "discarded" | "undone",
    ) => {
      // Checkbox changes are tentative until Apply selected.
      const keys = Array.isArray(target) ? target : [target]
      if (
        decision === "undone" ||
        decision === "discarded" ||
        keys.some((key) => !key.includes(":"))
      ) {
        void call("chat_decision", {
          id: recording,
          request: id,
          keys,
          decision,
        }).catch(report)
      }
      patch((s) => {
        const turn = s.turns[id] ?? restored[id]
        const review = turn?.review
        if (!review || (review.decisions.batch && decision !== "undone"))
          return s
        let { quick, decisions } = review
        if (decision === "undone") {
          decisions = { ...decisions }
          for (const key of keys) delete decisions[key]
        } else if (decision === "discarded") {
          if (!quick) return s
          const discarded = { ...quick.discarded }
          for (const key of keys) discarded[key] = true
          quick = { ...quick, discarded }
        } else {
          decisions = { ...decisions }
          for (const key of Array.isArray(target) ? target : [target])
            decisions[key] = decision
          if (quick) quick = freezeChoices(quick)
        }
        return {
          ...s,
          turns: {
            ...s.turns,
            [id]: {
              ...turn,
              review: { ...review, decisions, quick },
            },
          },
        }
      })
    },
    draft,
    edit,
    intent: composer.intent,
    scope: composer.scope ?? "all",
    text: composer.text ?? "",
    loading: list.isLoading || (history.isLoading && live?.thread !== thread),
    error: list.error || history.error,
    reload: () => void client.invalidateQueries({ queryKey: key }),
    busy: !!live || !!session.starting || ask.isPending,
    answering:
      (live?.thread === thread && !live.settled) || session.starting === thread,
    other:
      live && live.thread !== thread && !live.settled
        ? live.thread
        : session.starting !== thread
          ? session.starting
          : undefined,
    send: (args: Send) => {
      const current = client.getQueryData<Session>(sessionKey)
      if (current?.starting || current?.live) return
      const request = crypto.randomUUID()
      patch((s) => ({
        ...s,
        tabs: s.tabs ?? tabs,
        starting: thread,
        preparing: { request },
      }))
      ask.mutate({ ...args, request, source: thread, submitted: composer })
    },
    stop: () => {
      const request =
        live?.thread === thread && !live.settled
          ? live.id
          : session.starting === thread
            ? session.preparing?.request
            : undefined
      if (!request) return
      const state = client.getQueryData<Session>(sessionKey)
      if (!state || state.live?.stopping || state.preparing?.stopping) return
      if (state.live?.id !== request && state.preparing?.request !== request)
        return
      patch((s) => markStopping(s, request, true))
      cancelRequest(request)
    },
  }
}
