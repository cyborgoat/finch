import { labels } from "./labels"
import { invoke, type Channel } from "@tauri-apps/api/core"
import { createContext, useContext, useCallback } from "react"
import { QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
export type AudioData = { file: string; duration: number; peaks: number[] }
export type CaptureSource = "microphone" | "system"
export type RecordingVolume = Record<CaptureSource, number>
export type CaptureStatus = {
  elapsed: number
  paused: boolean
  microphone: { peak: number; silent: boolean } | null
  system: { peak: number; silent: boolean } | null
  // null means the source was not selected when recording started.
  muted: Record<CaptureSource, boolean | null>
}
export type Note = {
  id: string
  title: string
  body: string
  model: string
  coverage?: { kind: string; reduced: boolean; condensed: boolean }
}
export type SideNote = {
  id: string
  row: number | null
  start: number
  end: number
  quote: string
  body: string
  replaced: boolean
}
export type Job = {
  run_id: string
  result_note?: string | null
  kind: string
  status: "running" | "completed" | "cancelled" | "failed"
  error: string | null
  progress: number
  started: number
  stage:
    | "speakers"
    | "prepare"
    | "turns"
    | "chunks"
    | "note"
    | "extract"
    | "merge"
    | "compose"
    | "compact_note"
    | "waiting_model"
    | "retry_speech"
    | "retry_note"
    | "rate_limit"
    | "align"
  recovery?: { note_id: string }
  speaker_stage: string | null
  speaker_progress: number
  parts: [number, number] | null
  model: string
}
export type Segment = {
  start: number
  end: number
  speaker: string | null
  speaker_id?: string
  approximate?: boolean
  text: string
}
export type TranscriptHit = {
  id: number
  start: number
  length: number
  category: "exact" | "format" | "vocabulary" | "spelling" | "sound"
}
export type CorrectionTarget = {
  audio: string
  correction?: string
  row?: number
  segment?: Segment
  text?: string
}
export type TranscriptEdit = {
  target: CorrectionTarget
  body: string
  undo?: { correction?: string }
}
export type LibraryHit = {
  text: string
  row?: number | null
  at?: number | null
  note?: string
  side?: string
}
export type Summary = {
  pinned: boolean
  preview: string
  noteCount: number
  id: string
  title: string
  created: number
  audio: Pick<AudioData, "duration">
  job: Job | null
  ready: boolean
}
export type RecordingData = Omit<
  Summary,
  "ready" | "audio" | "pinned" | "preview" | "noteCount"
> & {
  audio: AudioData
  notes: Note[]
  side_notes: SideNote[]
  transcript: {
    originals?: Record<number, string>
    correction?: string
    text: string
    language: string | null
    segments: Segment[]
  }
}
export const contextWindows = ["32K", "64K", "128K", "256K"] as const
export type Config = {
  speech_hints?: string[]
  note_vocabulary?: boolean
  id: string
  name: string
  protocol: string
  mode: "fast" | "precise"
  credential: string | null
  url: string
  unverified_tls_url: string | null
  model: string
  thinking_effort: "auto" | "low" | "medium" | "high"
  context_window: "auto" | (typeof contextWindows)[number]
  model_context_limit: number | null
  model_output_limit: number | null
  max_output_tokens: number | null
  spelling_timeout_minutes: number | null
  keyed: boolean
  format: string
}
export type Template = { id: string; name: string; body: string }
export type Appearance = {
  theme: "system" | "light" | "dark"
  density: "compact" | "comfortable"
  reading_size: "small" | "default" | "large"
}
export type Spelling = { term: string; variants: string[] }
export type VocabularyPreview = {
  filename: string
  items: Spelling[]
  updated: number
  unchanged: number
  errors: { line: number; reason: "missing" | "term" | "variant" | "quotes" }[]
}
export type VocabularyChange =
  | { action: "import"; items: Spelling[] }
  | { action: "remember"; before: string; after: string }
  | { action: "save"; previous?: Spelling; item: Spelling }
  | { action: "delete"; previous: Spelling }

export type Voice = {
  id: string
  name: string
  personal: boolean
  enabled: boolean
  model: string
}
export type SampleSource =
  | { kind: "microphone"; file: string }
  | { kind: "recording"; id: string; audio: string; start: number; end: number }
export type SpeakerSuggestion = {
  old: string
  name: string
  source: string
  count: number
  start: number
  end: number
  preview: [number, number]
}
export type Settings = {
  voices: Voice[]
  vocabulary: Spelling[]
  appearance: Appearance
  recording_volume: RecordingVolume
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
  if (!profile?.model?.trim() || !/^https?:\/\//i.test(profile.url)) return
  try {
    const url = new URL(profile.url)
    if (url.host && !url.username && !url.password && !/[?#]/.test(profile.url))
      return { profile, host: url.host }
  } catch {
    // An incomplete saved endpoint should offer setup instead of breaking the view.
  }
}

export type Tab =
  | Category
  | "general"
  | "sound"
  | "vocabulary"
  | "notes"
  | "speakers"
  | "appearance"
  | "shortcuts"
  | "storage"
  | "about"
export type FolderDestination = { path: string; existing: boolean }
export type FolderMode = "fresh" | "migrate" | "open"
export type DataFolder = {
  path: string
  default_path: string
  error: string | null
}
type Id = { id: string }
type Connection = { kind: Category; config: Config; key: string | null }
export type Mention = Pick<Note, "id" | "title">
export type Activity = {
  can_replace_focus?: boolean
  action: string
  detail: string
  count: number
  total: number
}
export type ChatDelta =
  | { kind: "start" }
  | { kind: "confirm"; text: string }
  | {
      kind: "extend"
      text: {
        token: string
        minutes: number
        remaining: number
        waiting: boolean
      }
    }
  | { kind: "thinking" | "answer"; text: string }
  | { kind: "activity"; text: Activity }
  | { kind: "suggestions"; text: import("./proposals").Correction[] }
  | { kind: "decisions"; text: import("./proposals").ModelDecision[] }
export type ChatScope = "all" | "transcript" | "notes" | "focus"
export type ChatTurn = {
  spelling?: { kind: string; verdicts: import("./proposals").ModelDecision[] }
  discarded?: string[]
  mentions: Mention[]
  activity?: Activity[]
  id: string
  question: string
  answer: string
  thinking: string
  model: string
  status: "running" | "complete" | "stopped" | "failed" | "interrupted"
  stale: boolean
  error: string | null
  created: number
}
type Chat = Id & { thread: string }
type Commands = {
  data_folder: [void, DataFolder]
  pick_data_folder: [void, FolderDestination | null]
  switch_data_folder: [{ path: string; mode: FolderMode }, void]
  storage_info: [void, { bytes: number | null; recent: [string, boolean][] }]
  open_destination: [
    {
      destination:
        | "folder"
        | "downloads"
        | "organization"
        | "author"
        | "source"
        | "releases"
        | "docs"
        | "issues"
        | "license"
        | "ffmpeg"
        | "sherpa"
      language?: string
    },
    void,
  ]
  check_for_updates: [void, string | null]
  chat_threads: [Id, { id: string; title: string }[]]
  chat_messages: [Chat, ChatTurn[]]
  rename_chat: [Chat & { title: string }, void]
  delete_chat: [Chat, void]
  search_transcript: [Id & { query: string }, TranscriptHit[]]
  find_transcript_variants: [
    Id & {
      query: {
        preferred: string
        before: string
        spelling: boolean
        sound: boolean
        expanded: boolean
      }
    },
    import("./proposals").Correction[],
  ]
  ask_chat: [
    {
      ask: Chat & {
        request: string
        question: string
        retry?: string
        mentions: string[]
        recap: boolean
        proofread: boolean
        new_note: boolean
        explicit_focus: boolean
        timestamp?: CorrectionTarget
        scope: ChatScope
        focus?: {
          row?: string
          note?: string
          draft?: string
        }
        profile: Config
      }
      delta: Channel<ChatDelta>
    },
    void,
  ]
  review_spelling_context: [
    Id & {
      request: string
      profile: Config
      candidates: number[]
      delta: Channel<ChatDelta>
    },
    void,
  ]
  chat_decision: [
    Id & {
      request: string
      keys: string[]
      decision: "accepted" | "rejected" | "discarded" | "undone"
    },
    void,
  ]
  confirm_chat_review: [{ token: string; approved: boolean }, void]
  stop_chat: [Id & { request: string }, void]
  settings: [void, Settings]
  built_in_templates: [
    Pick<Settings, "output" | "style" | "format">,
    Template[],
  ]
  preview_vocabulary_import: [void, VocabularyPreview | null]
  update_vocabulary: [{ change: VocabularyChange }, Settings]
  save_template: [{ item: Template }, Settings]
  delete_template: [Id, Settings]
  preferences: [{ prefs: Settings }, Settings]
  library: [void, Summary[]]
  pin_recording: [Id & { pinned: boolean }, void]
  search_library: [{ query: string }, Record<string, LibraryHit[]>]
  suggest_title: [Id & { profile: Config; request: string }, string]
  detail: [Id, RecordingData]
  rename: [Id & { title: string }, void]
  speaker: [
    Id & {
      edit: {
        audio: string
        correction?: string
        old: string | null
        name: string
        first?: number
        source?: string
        count: number
        start: number
        end: number
      }
    },
    string,
  ]
  undo_speaker: [Id & { revision: string }, void]
  waveform_peaks: [{ file: string; start: number; end: number }, number[]]
  delete_recording: [Id, void]
  save_note: [Id & { note: Note }, string]
  edit_transcript: [Id & { edit: TranscriptEdit }, string | null]
  edit_transcript_batch: [Id & { edits: TranscriptEdit[] }, string | null]
  edit_side_note: [
    Id & {
      edit: {
        previous?: SideNote
        row?: number
        segment?: Segment
        body?: string
      }
    },
    SideNote | null,
  ]
  delete_note: [Id & { note: string }, void]
  media_limits: [void, [number, number]]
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
      stale: string[]
      version: string
      segmentation: string
      embedding: string
    },
  ]
  enroll_voice: [
    {
      enrollment: {
        replace?: string
        name: string
        personal: boolean
        consent: boolean
        source: SampleSource
      }
    },
    Settings,
  ]
  update_voice: [
    Id & { remove: boolean; name?: string; enabled?: boolean },
    Settings,
  ]
  identify_saved: [
    Id & { audio: string; correction?: string; request: string },
    SpeakerSuggestion[],
  ]
  apply_speakers: [Id & { edits: Commands["speaker"][0]["edit"][] }, string]
  hint_tokens: [{ terms: string[] }, number]
  retranscribe_segment: [
    Id & { profile: Config; target: CorrectionTarget; request: string },
    string,
  ]
  cancel_title: [Id & { request: string }, void]
  cancel_retranscription: [Id & { request: string }, void]
  cancel_interactive: [Id & { request: string }, void]
  start_capture: [
    Record<CaptureSource, boolean> & {
      volume?: RecordingVolume
      soundCheck?: boolean
    },
    CaptureStatus,
  ]
  check_levels: [{ volume: RecordingVolume }, CaptureStatus]
  finish_sound_check: [{ preview: boolean }, AudioData | null]
  pause_capture: [{ paused: boolean }, CaptureStatus]
  set_capture_muted: [{ source: CaptureSource; muted: boolean }, CaptureStatus]
  stop_capture: [void, AudioData]
  meter: [void, CaptureStatus]
  float_recorder: [void, boolean]
  process: [
    Id & {
      kind: string
      profile?: Config
      recovery?: string
      resume?: boolean
      confirmedCorrection?: string
    },
    string,
  ]
  cancel: [Id & { runId: string }, void]
  save_config: [Connection, Settings]
  select_profile: [Id & { kind: Category }, Settings]
  delete_profile: [Id & { kind: Category }, Settings]
  test_config: [
    Connection,
    {
      warning: string | null
      context_limit: number | null
      output_limit: number | null
    },
  ]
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
// Test status stays in memory for this app session only.
client.setQueryDefaults(["last-test"], { gcTime: Infinity })
export function refreshLibrary() {
  void client.invalidateQueries({ queryKey: ["library"] })
  void client.invalidateQueries({ queryKey: ["library-search"] })
}

export function refresh(id?: string) {
  refreshLibrary()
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
export function spellingFailure(turn: ChatTurn) {
  if (turn.status !== "failed" || !turn.error) return
  const match = /^spelling-incomplete (\d+) (.+)$/.exec(turn.error)
  if (match) return { count: Number(match[1]), reason: match[2] }
}

export function providerMessage(
  message: string,
  t: ReturnType<typeof useText>,
): string {
  const noteStep =
    /^(.+) · (Reviewing transcript|Consolidating findings|Writing note) · (\d+\/\d+) complete · (.+)$/.exec(
      message,
    )
  if (noteStep) {
    const [, model, stage, progress, reason] = noteStep
    const label =
      stage === "Reviewing transcript"
        ? "分批阅读转写"
        : stage === "Consolidating findings"
          ? "整理要点"
          : "撰写笔记"
    return t(
      message,
      model +
        " · " +
        label +
        " · 已完成 " +
        progress +
        " · " +
        providerMessage(reason, t),
    )
  }
  const http = /^(HTTP \d+ · )(.+)$/.exec(message)
  if (http) return http[1] + providerMessage(http[2], t)
  const stages = [
    [...labels.speakerNameRequired],
    [
      "Missing credential ID. Save a new API key in Settings.",
      "缺少凭据 ID，请在设置中重新保存 API key。",
    ],
    [
      "This model rejected vocabulary hints. Clear the hints in the speech profile.",
      "该模型拒绝了词汇提示。请在语音模型配置中清空提示。",
    ],
    [
      "The speech profile changed. Reopen the segment.",
      "语音模型配置已更改，请重新打开该片段。",
    ],
    [
      "Select up to 20 terms and 200 tokens.",
      "最多选择 20 个词条，共计不超过 200 个 token。",
    ],
    [
      "Vocabulary changed. Reopen the entry and try again.",
      "词汇表已更改，请重新打开词条后重试。",
    ],
    [
      "Enter a speaker name of up to 100 characters.",
      "请输入不超过 100 个字符的说话人姓名。",
    ],
    [
      "This person already has a voiceprint. Select Replace instead.",
      "已有该说话人的声纹，请选择替换。",
    ],
    [
      "More than one voice detected. Select a single speaker.",
      "检测到多位说话人，请仅选择一人发言的片段。",
    ],
    [
      "Select at least four seconds of clear speech.",
      "请至少选择 4 秒清晰的语音。",
    ],
    ["Select 4–30 seconds of audio.", "请选择 4 到 30 秒的音频。"],
    ["Could not extract a voiceprint.", "无法提取声纹。"],
    ["No available voiceprints.", "没有可用的声纹。"],
    ["Voiceprint unavailable.", "声纹不可用。"],
    ["Re-record required", "需要重新录制"],
    ["No speech detected.", "未检测到语音。"],
    ["A request is already running.", "有请求正在进行中。"],
    ["Invalid audio range.", "音频范围无效。"],
    ["Speaker analysis failed.", "说话人分析失败。"],
    [
      "Output limit reached before any answer (length). Increase the output limit or reduce reasoning effort.",
      "输出令牌用尽，模型未生成正文。请提高输出上限或降低推理强度。",
    ],
    [
      "The model returned reasoning only. Check reasoning effort and output limits.",
      "模型只返回了推理内容。请检查推理强度与输出上限。",
    ],
    [
      "Empty response. Check the gateway's answer format and model availability.",
      "回复为空。请检查网关的响应格式及模型是否可用。",
    ],
    [" Retry failed. ", " 重试失败。"],
    ["Source selection failed. ", "选择来源失败。"],
    ["Recording review failed. ", "分批阅读失败。"],
    ["Final answer failed. ", "生成最终回答失败。"],
  ]
  for (const [prefix, zh] of stages) {
    if (message.startsWith(prefix))
      return t(prefix, zh) + providerMessage(message.slice(prefix.length), t)
  }
  if (
    message ===
    "Could not verify the transcript corrections. Retry with a more specific request."
  )
    return t(message, "无法核实转写更正。请提供更具体的要求后重试。")
  if (message === "A referenced note is no longer available.")
    return t(message, "引用的笔记已不可用，请移除后重试。")
  if (message === "Switch to a scope that includes notes.")
    return t(message, "请切换到包含笔记的来源范围。")
  if (message === "Could not condense the recording within the model limit.")
    return t(message, "无法在模型限制内合并录音摘要。")
  if (message === "Invalid tool arguments." || message === "Invalid tool call.")
    return t(
      "The model requested an invalid read. Retry or switch models.",
      "模型请求的读取操作无效。请重试或切换模型。",
    )
  const budget = /^chat-budget (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(message)
  if (budget) {
    const [sources, question, instructions, output, limit] = budget
      .slice(1)
      .map((n) => Number(n).toLocaleString())
    return t(
      `Estimated tokens exceed the ${limit} limit. Sources use ${sources}, your message ${question}, and instructions ${instructions}. Finch reserves ${output} for the reply. Narrow the sources or choose a larger context window.`,
      `预计令牌数超出 ${limit} 上限。来源占 ${sources}，消息占 ${question}，指令占 ${instructions}，回复预留 ${output}。请缩小来源范围或选择更大的上下文窗口。`,
    )
  }
  if (message === "Connection closed before the reply finished.")
    return t(
      "The stream ended without confirming completion. Check your connection or gateway and retry.",
      "数据流结束时未收到完成信号。请检查网络或网关后重试。",
    )
  if (message === "The provider interrupted the reply.")
    return t(
      "The provider stopped this reply. Try rephrasing your question or switching models.",
      "服务商中止了回答。请尝试修改问题或切换模型。",
    )
  if (
    message === "Invalid chat stream." ||
    message === "Invalid stream encoding."
  )
    return t(
      "Couldn’t read the reply stream. Check the profile’s API format and streaming support.",
      "无法读取回答数据流。请检查模型配置的 API format 和流式输出支持。",
    )
  if (
    message === "The input and reply budget exceed the selected context window."
  )
    return t(
      "The recording and reply need more context. In Settings → Language models, choose a larger supported context window or lower Max output tokens.",
      "录音内容和回复所需的令牌超出上下文窗口。请在设置 → 语言模型中选择更大的 Context window（须在模型支持范围内），或降低 Max output tokens。",
    )
  if (message === "Reply reached the model output limit.")
    return t(
      "Reply reached the model output limit. Check Max output tokens in Settings → Language models, or ask for a shorter reply.",
      "回答已达到模型输出上限。请在设置 → 语言模型中检查 Max output tokens，或要求模型简短回答。",
    )
  if (
    message ===
    "Output limit reached before any answer (reasoning used the allowance)."
  )
    return t(
      "Output limit reached before any answer because reasoning used the allowance. Increase Max output tokens or lower Thinking effort in Settings → Language models.",
      "推理消耗了全部输出令牌，模型未能生成正文。请在设置 → 语言模型中提高 Max output tokens 或降低 Thinking effort。",
    )
  const translations: Record<string, string> = {
    "The model took over 3 minutes to review a spelling batch.":
      "模型检查一批拼写的用时超过了 3 分钟。",
    "Other requests kept the model busy for 3 minutes.":
      "其他请求占用了模型，已等待 3 分钟。",
    "The provider does not support streaming spelling checks.":
      "模型服务不支持流式拼写检查。",
    "Some replacements overlap. Check each replacement separately.":
      "部分替换位置重叠，请分开检查。",
    "The model could not interpret the spelling request.":
      "模型未能解析拼写检查请求。",
    "The model returned an unreadable spelling review.":
      "模型返回的拼写检查结果格式无效。",
    "The model skipped or duplicated some spelling decisions.":
      "模型遗漏或重复了部分拼写判断。",
    "The recording and conversation may exceed the model's context limit. Try a larger-context model or a new chat.":
      "录音和对话可能超出模型上下文限制。请切换到上下文更大的模型或新建对话。",
    "Check the API key and model access": "请检查 API key 和模型访问权限。",
    "Check the base URL and model ID": "请检查 Base URL 和 Model ID。",
    "Check rate limits or billing": "请检查请求频率限制或账户余额。",
    "Provider request failed": "模型服务请求失败。",
    "Invalid provider response": "模型服务返回的响应格式无效。",
    "Check the model and response format": "请检查模型和响应格式。",
    "Could not read the provider response.": "无法读取模型服务的响应。",
    "Could not connect to the server. Check the address, port and network access.":
      "无法连接服务器。请检查地址、端口和网络连接。",
    "The connection closed before the provider finished responding.":
      "模型服务完成响应前连接已关闭。",
    "No HTTP response received. Check the provider and network connection.":
      "未收到 HTTP 响应，请检查模型服务和网络连接。",
    "The model stopped responding. Retry or choose another model.":
      "模型没有响应，请重试或切换模型。",
    "The model kept repeating itself without answering. Retry or choose another model.":
      "模型反复生成相同内容，未能给出回答。请重试或切换模型。",
    "The model cited a source it did not read.": "模型引用了未读取的来源。",
    "The model returned a quote that does not match the sources.":
      "模型返回的引文与来源不符。",
    "The model couldn't start the spelling check. Retry or choose another model.":
      "模型未能启动拼写检查。请重试或切换模型。",
    "The model couldn't complete the requested lookup. Retry or choose another model.":
      "模型未能完成查询，请重试或切换模型。",
    "The model did not call the required tool correctly.":
      "模型未能正确调用所需工具。",
    "Sources or model changed. Ask again.": "来源或模型已更改，请重新提问。",
    "Invalid proposal target.": "修改建议的目标无效。",
    "TLS certificate issuer is not trusted.": "不信任此 TLS 证书的签发机构。",
    "TLS certificate validation failed. Check the hostname, certificate validity and system clock.":
      "TLS 证书验证失败。请检查主机名、证书有效期及系统时间。",
    "TLS handshake failed. Check the HTTPS address and port.":
      "TLS 握手失败。请检查 HTTPS 地址和端口。",
    "The model finished without an answer. Try another model or increase the output limit.":
      "模型未生成回答，请切换模型或提高输出上限。",
    "The model returned no findings for a review batch. Try another model or increase the output limit.":
      "模型未返回本批次的阅读结果，请切换模型或提高输出上限。",
    "The transcript, template or model settings changed. Generate a new note from Notes.":
      "转写、模板或模型设置已更改，请在笔记中重新生成。",
    "Input exceeds the gateway context limit. Check the model context setting or shorten the template.":
      "输入超出网关上下文限制。请检查模型上下文设置或缩短模板。",
    "Rate limit reached. Resume generation when the gateway allows requests again.":
      "已达到请求频率限制，请在网关恢复后继续生成。",
    "Provider unavailable. Check the gateway status and resume later.":
      "服务不可用，请检查网关状态，稍后继续生成。",
    "Check model ID, token parameters and gateway compatibility.":
      "请检查 Model ID、令牌参数及网关兼容性。",
    " The automatic retry was already used.": " 已用完本次任务的自动重试机会。",
    " Retry also returned no answer.": " 重试后仍未收到正文。",
    "The compact response also ran out of space or was empty. Increase the output limit or reduce reasoning effort.":
      "精简后仍超出上限或未返回正文，请提高输出上限或降低推理强度。",
    "No text returned by the model.": "模型未返回文本。",
    "The model finished without writing the note. Try a larger output limit or a different model.":
      "模型未生成笔记，请提高输出上限或切换模型。",
    "The model returned no note body.": "模型未返回笔记正文。",
    "The transcript, template or recovery draft changed. Generate a new note from Notes.":
      "转写、模板或恢复草稿已更改，请在笔记中重新生成。",
    "Active profile changed. Review the destination and try again.":
      "当前模型配置已更改。请确认发送目标后重试。",
    "Request timed out. Check the server and network connection.":
      "请求超时。请检查服务器和网络连接。",
    "DNS lookup failed. Check the server name and DNS settings.":
      "DNS 查询失败。请检查服务器名称和 DNS 设置。",
    "Enter a profile name.": "请输入配置名称。",
    "Enter a model ID.": "请输入 Model ID。",
    "Choose a different profile name.": "该配置名称已存在，请换一个名称。",
    "Enter a base URL starting with https:// or http://.":
      "请输入以 https:// 或 http:// 开头的 Base URL。",
    "The transcript changed. Review the current text and try again.":
      "转写已更改，请核对当前内容后重试。",
    "Enter transcript text.": "请输入转写文本。",
    "This segment is too long for the model. Edit it directly in Transcript.":
      "此片段超出模型可处理的长度，请直接在转写中编辑。",
    "Enter a base URL without credentials or query parameters.":
      "Base URL 不能包含登录信息、查询参数或片段。",
  }
  return t(message, translations[message] ?? message)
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
