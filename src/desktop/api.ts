import { invoke, type Channel } from "@tauri-apps/api/core"
import { createContext, useContext, useCallback } from "react"
import { QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
export type AudioData = { file: string; duration: number; peaks: number[] }
export type Note = { id: string; title: string; body: string; model: string }
export type Job = {
  kind: string
  status: "running" | "completed" | "cancelled" | "failed"
  error: string | null
  progress: number
  started: number
  stage: "speakers" | "prepare" | "turns" | "chunks" | "note" | "align"
  speaker_stage: string | null
  speaker_progress: number
  parts: [number, number] | null
  model: string
}
export type Segment = {
  start: number
  end: number
  speaker: string | null
  approximate?: boolean
  text: string
}
export type Summary = {
  id: string
  title: string
  created: number
  audio: Pick<AudioData, "duration">
  job: Job | null
  ready: boolean
}
export type RecordingData = Omit<Summary, "ready" | "audio"> & {
  audio: AudioData
  notes: Note[]
  transcript: { text: string; language: string | null; segments: Segment[] }
}
export type Config = {
  id: string
  name: string
  protocol: string
  mode: "fast" | "precise"
  credential: string | null
  url: string
  unverified_tls_url: string | null
  model: string
  keyed: boolean
  format: string
}
export type Template = { id: string; name: string; body: string }
export type Appearance = {
  theme: "system" | "light" | "dark"
  density: "compact" | "comfortable"
  reading_size: "small" | "default" | "large"
}
export type Settings = {
  appearance: Appearance
  templates: Template[]
  language: string
  transcript_language: "auto" | "en" | "zh"
  output: string
  name: string
  format: string
  style: string
  autosave: boolean
  diarization: boolean
  match_voice: boolean
  speech: Config[]
  llm: Config[]
}
export type Category = "speech" | "llm"

// Only the first profile is active. Never fall back to another destination.
export function activeProfile(profiles: Config[]) {
  const profile = profiles?.[0]
  if (!profile?.model?.trim() || !profile.url) return
  try {
    const url = new URL(profile.url)
    if (url.protocol === "http:" || url.protocol === "https:")
      return { profile, host: url.host }
  } catch {
    // An incomplete saved endpoint should offer setup instead of breaking the view.
  }
}

export type Tab =
  Category | "general" | "notes" | "speakers" | "appearance" | "shortcuts"
type Id = { id: string }
type Connection = { kind: Category; config: Config; key: string | null }
export type ChatTurn = {
  id: string
  question: string
  answer: string
  model: string
  status: "running" | "complete" | "stopped" | "failed" | "interrupted"
  stale: boolean
  error: string | null
  created: number
}
type Chat = Id & { thread: string }
type Commands = {
  chat_threads: [Id, { id: string; title: string }[]]
  chat_messages: [Chat, ChatTurn[]]
  create_chat: [Id, string]
  rename_chat: [Chat & { title: string }, void]
  delete_chat: [Chat, void]
  ask_chat: [
    {
      ask: Chat & {
        request: string
        question: string
        retry?: string
        profile: Config
      }
      delta: Channel<string>
    },
    void,
  ]
  stop_chat: [Id & { request: string }, void]
  settings: [void, Settings]
  built_in_templates: [void, Template[]]
  save_template: [{ item: Template }, Settings]
  delete_template: [Id, Settings]
  preferences: [{ prefs: Settings }, void]
  library: [void, Summary[]]
  detail: [Id, RecordingData]
  rename: [Id & { title: string }, void]
  speaker: [Id & { old: string; name: string }, void]
  delete_recording: [Id, void]
  save_note: [Id & { note: Note }, string]
  delete_note: [Id & { note: string }, void]
  import_audio: [{ path: string }, AudioData]
  save_audio: [{ file: string; title: string }, string]
  discard_audio: [{ file: string }, void]
  edit_audio: [
    Id & {
      edit: { start: number; end: number; replace: boolean; silence: boolean }
    },
    string,
  ]
  export_file: [Id & { kind: string; path: string }, void]
  voice_status: [
    void,
    {
      enrolled: boolean
      stale: boolean
      version: string
      segmentation: string
      embedding: string
    },
  ]
  enroll_voice: [{ file: string }, void]
  remove_voice: [void, void]
  start_capture: [{ system: boolean }, void]
  pause_capture: [{ paused: boolean }, void]
  stop_capture: [void, AudioData]
  meter: [void, [number, number, boolean]]
  float_recorder: [void, boolean]
  process: [Id & { kind: string; profile?: Config }, void]
  cancel: [Id, void]
  save_config: [Connection, Settings]
  select_profile: [Id & { kind: Category }, Settings]
  delete_profile: [Id & { kind: Category }, Settings]
  test_config: [Connection, string | null]
}
export function call<K extends keyof Commands>(
  cmd: K,
  ...args: Commands[K][0] extends void ? [] : [Commands[K][0]]
) {
  return invoke<Commands[K][1]>(
    cmd,
    args[0] as Record<string, unknown> | undefined,
  )
}
export const client = new QueryClient({
  // These queries read local Tauri state even when the OS reports no internet.
  defaultOptions: {
    queries: {
      networkMode: "always",
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})
export function refresh(id?: string) {
  void client.invalidateQueries({ queryKey: ["library"] })
  if (id) void client.invalidateQueries({ queryKey: ["detail", id] })
}
export const report = (e: unknown) => {
  toast.error(String(e))
}
export const Locale = createContext("en")
export function useText() {
  const lang = useContext(Locale)
  return useCallback(
    (en: string, zh: string) => (lang === "zh" ? zh : en),
    [lang],
  )
}
export function httpWarning(base: string, t: ReturnType<typeof useText>) {
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return ""
  }
  if (
    url.protocol !== "http:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    return ""
  return t(
    `HTTP sends your data and any API key to ${url.host} without encryption. Use HTTP only on a trusted network.`,
    `HTTP 会将数据和 API 密钥以明文发送至 ${url.host}。请仅在可信网络上继续。`,
  )
}
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds || 0))
  return [
    ...(s >= 3600 ? [Math.floor(s / 3600)] : []),
    Math.floor(s / 60) % 60,
    s % 60,
  ]
    .map((v) => String(v).padStart(2, "0"))
    .join(":")
}
export const mac = navigator.userAgent.includes("Macintosh")
export const mod = mac ? "⌘" : "Ctrl+"
