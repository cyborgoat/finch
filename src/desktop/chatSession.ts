import { useCallback, useSyncExternalStore } from "react"
import { Channel } from "@tauri-apps/api/core"
import { confirm } from "@tauri-apps/plugin-dialog"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  call,
  client,
  httpWarning,
  report,
  useText,
  type ChatTurn,
  type Config,
} from "./api"

type Live = ChatTurn & { thread: string; retry?: string }
type Session = {
  selected?: string
  drafts: Record<string, string>
  approved: string[]
  live?: Live
}

// Query observers batch updates. Subscribe synchronously for controlled input
// so pressing Enter immediately after editing sends the visible text.
const empty: Session = { drafts: {}, approved: [] }
client.setQueryDefaults(["chat-session"], { gcTime: Infinity })

// Keep drafts and the in-flight turn available while switching views. Only saved
// conversations go to SQLite. Every IPC channel belongs to exactly one request.
export function useChats(id: string, updated: number) {
  const t = useText()
  const key = ["chat", id]
  const sessionKey = ["chat-session", id]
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
    client.setQueryData<Session>(sessionKey, (s) => update(s ?? empty))
  }
  const listKey = [...key, "threads"]
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => call("chat_threads", { id }),
  })
  const threads = list.data ?? []
  const thread = session.selected ?? threads[0]?.id ?? ""
  const history = useQuery({
    queryKey: [...key, "turns", thread, updated],
    queryFn: () => call("chat_messages", { id, thread }),
    enabled: !!thread,
  })
  function select(selected?: string) {
    patch((s) => ({ ...s, selected }))
  }
  function draft(text: string) {
    patch((s) => ({ ...s, drafts: { ...s.drafts, [thread]: text } }))
  }
  const refresh = () => client.invalidateQueries({ queryKey: listKey })
  async function rename(title: string) {
    await call("rename_chat", { id, thread, title })
    await refresh()
  }
  async function remove() {
    if (
      !(await confirm(
        t("Delete this chat and all its messages?", "删除此对话及其全部消息？"),
        { kind: "warning" },
      ))
    )
      return
    await call("delete_chat", { id, thread })
    patch((s) => {
      const drafts = { ...s.drafts }
      delete drafts[thread]
      return {
        ...s,
        drafts,
        selected: threads.find((item) => item.id !== thread)?.id ?? "",
      }
    })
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
    }: {
      question: string
      profile: Config
      previous?: Pick<ChatTurn, "id" | "status">
    }) => {
      const destination = JSON.stringify([
        profile.id,
        profile.protocol,
        profile.url,
        profile.model,
      ])
      if (!session.approved.includes(destination)) {
        const warning = httpWarning(profile.url, t)
        if (
          !(await confirm(
            [
              t(
                "Send this recording’s saved transcript and notes, your question and this chat’s relevant history to this AI model? Audio stays on this device.",
                "将此录音已保存的转写、笔记、你的问题和本对话的相关历史发送给此 AI 模型？音频保留在本机。",
              ),
              [profile.name, profile.url, profile.model].join("\n"),
              warning,
              t(
                "Remember for this recording and model until Finch quits.",
                "本次使用 Finch 期间，记住此录音和模型的选择。",
              ),
            ]
              .filter(Boolean)
              .join("\n\n"),
            { title: "Finch", kind: warning ? "warning" : "info" },
          ))
        )
          return
        patch((s) => ({ ...s, approved: [...s.approved, destination] }))
      }
      const retry = previous?.status === "complete" ? undefined : previous?.id
      const target = thread || (await call("create_chat", { id }))
      const request = crypto.randomUUID()
      const live: Live = {
        thread: target,
        id: request,
        question,
        model: profile.model,
        status: "running",
        created: Date.now(),
        answer: "",
        stale: false,
        error: null,
        retry,
      }
      patch((s) => ({
        ...s,
        selected: target,
        live,
        drafts: previous ? s.drafts : { ...s.drafts, [thread]: "" },
      }))
      const delta = new Channel<string>((text) => {
        if (!text) {
          void refresh()
          return
        }
        patch((s) =>
          s.live?.id === request
            ? { ...s, live: { ...s.live, answer: s.live.answer + text } }
            : s,
        )
      })
      try {
        await call("ask_chat", {
          ask: { id, thread: target, request, question, profile, retry },
          delta,
        })
      } catch (e) {
        if (!previous)
          patch((s) => ({
            ...s,
            drafts: { ...s.drafts, [target]: s.drafts[target] || question },
          }))
        throw e
      } finally {
        await Promise.all([
          refresh(),
          client.invalidateQueries({ queryKey: [...key, "turns", target] }),
        ])
        patch((s) => ({ ...s, live: undefined }))
      }
    },
    onError: report,
  })
  const live = session.live
  const turns = (history.data ?? []).filter(
    (turn) => turn.id !== live?.id && turn.id !== live?.retry,
  )
  if (live?.thread === thread) turns.push(live)
  return {
    threads,
    thread,
    select,
    rename,
    remove,
    turns,
    draft,
    text: session.drafts[thread] ?? "",
    loading: list.isLoading || (history.isLoading && !live),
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
