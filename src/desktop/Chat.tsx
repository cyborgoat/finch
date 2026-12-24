import type { Assistant } from "./Assistant"
import { CorrectionReview } from "./CorrectionReview"
import { ChangeReview } from "./ChangeReview"
import { correctionBatch, proposals, sameNote, type Intent } from "./proposals"
import { timestampLookup, timestampToken } from "./transcriptTimeline"
import { correctionTarget } from "./TranscriptEditor"
import type { ChatRequest } from "./TranscriptSelection"
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react"
import {
  ArrowDown,
  X,
  ArrowUp,
  AudioLines,
  Check,
  Copy,
  FileText,
  NotebookPen,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Square,
  ShieldAlert,
} from "lucide-react"
import {
  MarkdownContent,
  mapProse,
} from "@/components/documents/MarkdownContent"
import { Reasoning } from "@/components/ai-elements/reasoning"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { ChatPrompt, ToolActivity } from "./ChatPrompt"
import { Suggestion } from "@/components/ai-elements/prompt-input"
import { InlineCitation } from "@/components/ai-elements/inline-citation"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { useChats } from "./chatSession"
import {
  activeProfile,
  clock,
  connectionWarning,
  providerMessage,
  report,
  useText,
  type Note,
  type ChatScope,
  type RecordingData,
  type Settings,
  type ChatTurn,
} from "./api"
import { ChatWorkspace } from "./ChatWorkspace"
import { Icon } from "./controls"
import { QuickProfile } from "./Profiles"
import "./chat.css"

type Sources = {
  assistant: Assistant
  r: RecordingData
  seek: (seconds: number) => void
  openNote: (id: string) => void
}
type Props = Sources & {
  request?: ChatRequest
  handled: () => void
  playback: RefObject<number>
  updated: number
  prefs: Settings
  setup: () => void
  transcribe: () => void
  write: () => Promise<void>
  createNote: (note: Note) => void
}

function Citation({
  code,
  r,
  seek,
  openNote,
  assistant,
}: Sources & { code: string }) {
  const t = useText()
  const i = Number(code.slice(1)) - 1
  const note = code.startsWith("N") ? r.notes[i] : undefined
  const segment = code.startsWith("T") ? r.transcript.segments[i] : undefined
  const plain =
    code === "T0" && !r.transcript.segments.some((s) => s.text.trim())
  const side = code.startsWith("S") ? r.side_notes[i] : undefined
  const text =
    side?.body ||
    note?.body ||
    segment?.text ||
    (plain ? r.transcript.text : "")
  if (!text.trim() || (!side && !note && !r.transcript.text.trim()))
    return (
      <small className="badSource">
        {t("Source unavailable", "来源不可用")}
      </small>
    )
  const label = side
    ? t("Side note · ", "旁注 · ") + clock(side.start)
    : note
      ? t("Note · ", "笔记 · ") +
        (note.title || t("Untitled note", "无标题笔记"))
      : t("Transcript", "转写") + (segment ? " · " + clock(segment.start) : "")
  const preview =
    (segment?.speaker ? segment.speaker + " · " : "") +
    text.trim().slice(0, 280)
  return (
    <InlineCitation
      label={label}
      preview={preview + (text.length > 280 ? "…" : "")}
      onClick={() => {
        if (note) openNote(note.id)
        else if (side) {
          if (!side.replaced) seek(side.start)
          if (side.row !== null) assistant.reveal(side.row)
        } else if (segment) {
          seek(segment.start)
          assistant.reveal(i)
        }
      }}
    />
  )
}

function Answer({
  assistant,
  chat,
  turn,
  r,
  seek,
  openNote,
  retry,
  createNote,
}: Sources & {
  chat: ReturnType<typeof useChats>
  turn: ChatTurn
  retry?: () => void
  createNote: Props["createNote"]
}) {
  const t = useText()
  const [copied, setCopied] = useState(false)
  const live = turn.status === "running"
  const thinking = !!turn.thinking?.trim() && live && !turn.answer.trim()
  const incomplete = turn.status !== "complete" && !live
  const batch = useMemo(
    () => turn.status === "complete" && correctionBatch(turn.answer),
    [turn.status, turn.answer],
  )
  const editing =
    turn.answer.startsWith('{"corrections":') ||
    /^\s*(?:```(?:json)?\s*)?\{\s*"changes"/.test(turn.answer)
  const changes =
    !batch && editing && turn.status === "complete" && proposals(turn.answer)
  const review = chat.review(turn.id)
  function answerText(body = turn.answer, source = r) {
    return mapProse(body, (text) =>
      text.replace(/\[\[([TNS])(\d+)\]\]/g, (match, kind, num) => {
        // Never resolve an old citation against the recording's new source order.
        if (turn.stale && source === r) return match
        const i = Number(num) - 1
        if (kind === "N") {
          const note = source.notes[i]
          return note
            ? "[" +
                t("Note", "笔记") +
                " · " +
                (note.title.trim() || t("Untitled note", "无标题笔记")) +
                "]"
            : match
        }
        if (num === "0" && r.transcript.text.trim())
          return t("[Transcript]", "[转写]")
        if (kind === "S") {
          const n = source.side_notes[i]
          return n
            ? "[" + t("Side note", "旁注") + " · " + clock(n.start) + "]"
            : match
        }
        const s = source.transcript.segments[i]
        return s ? "[" + clock(s.start) + "]" : match
      }),
    )
  }
  function citation(code: string) {
    return turn.stale || live ? (
      <span className="sourceRef">[{code}]</span>
    ) : (
      <Citation
        code={code}
        assistant={assistant}
        r={r}
        seek={seek}
        openNote={openNote}
      />
    )
  }
  function startNote() {
    const question = turn.question.trim().replace(/\s+/g, " ")
    const chars = Array.from(question)
    const title =
      chars.length > 60 ? chars.slice(0, 59).join("").trimEnd() + "…" : question
    createNote({
      id: "",
      title: title || t("Chat answer", "对话回答"),
      body: answerText(),
      model: turn.model,
    })
  }
  async function copy() {
    await navigator.clipboard.writeText(
      batch
        ? batch.map((e) => e.before + " → " + e.after).join("\n")
        : changes
          ? changes.map((c) => answerText(c.body)).join("\n\n")
          : answerText(),
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  return (
    <Message>
      <MessageContent>
        {turn.stale && (
          <small>
            {t(
              "Sources changed since this answer. Links are disabled.",
              "回答后来源已更改，链接已停用。",
            )}
          </small>
        )}
        {!!turn.activity?.length && (
          <ToolActivity steps={turn.activity} live={live} />
        )}
        {turn.thinking?.trim() && (
          <Reasoning
            streaming={thinking}
            label={
              thinking ? t("Thinking…", "思考中…") : t("Thinking", "思考过程")
            }
          >
            {turn.thinking}
          </Reasoning>
        )}
        {!thinking && (
          <div className="chatMarkdown">
            {batch ? (
              <CorrectionReview
                edits={batch}
                review={review}
                stale={turn.stale}
                assistant={assistant}
                seek={seek}
                decide={(keys, status) => chat.decide(turn.id, keys, status)}
              />
            ) : changes ? (
              <ChangeReview
                changes={changes}
                stale={turn.stale}
                review={review}
                assistant={assistant}
                model={turn.model}
                decide={(target, status) =>
                  chat.decide(turn.id, target, status)
                }
                citation={citation}
                resolve={(body) => answerText(body, review?.origin.record)}
              />
            ) : editing ? (
              live ? null : (
                <small>
                  {t(
                    "Incomplete or invalid change proposal. Retry to review edits.",
                    "更改建议不完整或无效。请重试。",
                  )}
                </small>
              )
            ) : (
              <MarkdownContent citation={citation}>
                {turn.answer}
              </MarkdownContent>
            )}
            {live && (
              <small role="status">
                <LoaderCircle className="spin" />
                {editing
                  ? t("Preparing changes…", "正在准备更改…")
                  : t("Answering…", "正在回答…")}
              </small>
            )}
          </div>
        )}
        {incomplete && (
          <small role="status" className={turn.error ? "danger" : ""}>
            {turn.status === "stopped"
              ? t("Stopped", "已停止")
              : turn.status === "interrupted"
                ? t("Interrupted", "已中断")
                : turn.error?.includes("context limit")
                  ? t(
                      turn.error,
                      "内容可能超出模型上下文限制，请选择更大上下文的模型或开始新对话。",
                    )
                  : (turn.error && providerMessage(turn.error, t)) ||
                    t("Could not finish this reply.", "无法完成回答。")}
          </small>
        )}
        <MessageFooter className="chatMeta">
          <span>{turn.model}</span>
          {turn.answer && !live && (
            <Icon
              label={
                copied ? t("Copied", "已复制") : t("Copy answer", "复制回答")
              }
              onClick={() => void copy().catch(report)}
            >
              {copied ? <Check /> : <Copy />}
            </Icon>
          )}
          {turn.status === "complete" &&
            !editing &&
            !changes &&
            assistant.current && (
              <>
                <button
                  className="plain"
                  onClick={() => assistant.insert(answerText())}
                >
                  {t("Insert", "插入")}
                </button>
                <button
                  className="plain"
                  onClick={() => assistant.append(answerText())}
                >
                  {t("Append", "追加")}
                </button>
              </>
            )}
          {turn.status === "complete" &&
            !editing &&
            !changes &&
            turn.answer.trim() && (
              <button type="button" className="plain" onClick={startNote}>
                <NotebookPen />
                {t("Create note", "创建笔记")}
              </button>
            )}
          {retry && !live && (
            <button className="plain" onClick={retry}>
              <RotateCcw />
              {t("Retry", "重试")}
            </button>
          )}
        </MessageFooter>
      </MessageContent>
    </Message>
  )
}

export default function Chat({
  assistant,
  r,
  playback,
  request,
  handled,
  updated,
  prefs,
  seek,
  openNote,
  setup,
  transcribe,
  write,
  createNote,
}: Props) {
  const t = useText()
  const chat = useChats(r.id, updated)
  const input = useRef<HTMLTextAreaElement>(null)
  const destination = activeProfile(prefs.llm)
  const profile = destination?.profile
  const warning = profile && connectionWarning(profile, t)
  const speech = activeProfile(prefs.speech)
  const noteCount = r.notes.filter((note) => note.body.trim()).length
  const transcript = !!r.transcript.text.trim()
  const [playhead, snapshot] = useState(0)
  const lookup = timestampLookup(
    chat.text,
    r.transcript.segments,
    r.audio.duration,
    playhead,
  )
  const hasNotes = noteCount > 0 || r.side_notes.length > 0
  const timeBlocked =
    !!chat.intent ||
    chat.mentions.length > 0 ||
    (hasNotes && chat.scope === "notes")
  function timeIntent(index: number): Intent {
    return {
      row: index,
      segment: r.transcript.segments[index],
      timestamp: correctionTarget(r, index),
    }
  }
  const begin = useEffectEvent((action: ChatRequest) => {
    const row = action.row
    const segment = row === undefined ? undefined : r.transcript.segments[row]
    if (action.proofread || action.selection) {
      const intent = action.proofread
        ? { proofread: true }
        : {
            ...(row !== undefined && segment ? timeIntent(row) : {}),
            selection: action.selection,
          }
      chat.compose({
        intent,
        text: action.selection
          ? (segment ? "@" + clock(segment.start) + " " : "") +
            "“" +
            action.selection +
            "” "
          : "",
      })
    }
    handled()
    requestAnimationFrame(() => input.current?.focus())
  })
  useEffect(() => {
    if (request && !chat.initializing) begin(request)
  }, [request, chat.initializing])
  function chooseTime(index: number) {
    if (!lookup || timeBlocked) return
    const token =
      "@" +
      (lookup.resolved === index
        ? lookup.value
        : clock(r.transcript.segments[index].start))
    const text =
      chat.text.slice(0, lookup.start) + token + chat.text.slice(lookup.end)
    chat.edit({ intent: timeIntent(index), text })
    requestAnimationFrame(() => {
      input.current?.focus()
      const cursor = lookup.start + token.length
      input.current?.setSelectionRange(cursor, cursor)
    })
  }
  function questionText(turn: ChatTurn) {
    const row = chat.context(turn.id)?.timestamp?.row
    if (row === undefined || turn.stale) return turn.question
    const token = timestampToken(turn.question)
    if (!token) return turn.question
    return (
      <>
        {turn.question.slice(0, token.start)}
        <button
          className="sentMention sentTimestamp"
          type="button"
          onClick={() => assistant.reveal(row)}
        >
          {turn.question.slice(token.start, token.end)}
        </button>
        {turn.question.slice(token.end)}
      </>
    )
  }
  const intent =
    chat.intent ??
    (!timeBlocked && lookup?.resolved !== undefined
      ? timeIntent(lookup.resolved)
      : undefined)
  const row = intent?.row
  const focused = assistant.current
  const saved = focused && r.notes.find((n) => sameNote(n, focused))
  const target = intent?.note || (!intent ? saved : undefined)
  const ready =
    transcript ||
    noteCount > 0 ||
    !!r.side_notes.length ||
    !!target ||
    row !== undefined
  function attach(next: Intent) {
    chat.edit({ intent: next })
    input.current?.focus()
  }
  const contextLabel =
    row !== undefined
      ? t("Segment · ", "片段 · ") +
        clock(r.transcript.segments[row]?.start ?? 0)
      : intent?.selection
        ? t("Selected text", "选中文本")
        : intent?.proofread
          ? t("Correct transcript", "更正转写")
          : intent?.recap
            ? t("Cited recap", "引用回顾")
            : intent?.note
              ? t("Current note including draft", "当前笔记及草稿")
              : undefined
  const scopes: Partial<Record<ChatScope, string>> = {
    all: t("Sources", "来源"),
  }
  if (transcript && hasNotes && !intent?.note && row === undefined) {
    if (!intent?.recap) scopes.transcript = t("Transcript only", "仅转写")
    scopes.notes = t("Notes only", "仅笔记和旁注")
  }
  if (
    !intent?.timestamp &&
    (target || row !== undefined) &&
    (transcript || hasNotes)
  ) {
    scopes.focus =
      row !== undefined
        ? t("This segment and its side note", "仅此片段及其旁注")
        : t("Current note only", "仅当前笔记")
  }
  const scope: ChatScope =
    intent?.proofread || (intent?.selection && !intent.timestamp)
      ? "transcript"
      : intent?.timestamp
        ? "focus"
        : scopes[chat.scope]
          ? chat.scope
          : "all"
  const sourceActions = (
    <div className="chatSourceActions">
      <button disabled={r.job?.status === "running"} onClick={transcribe}>
        <AudioLines />
        {speech
          ? t("Transcribe recording", "转写录音")
          : t("Set up speech model", "配置语音识别模型")}
      </button>
      <button onClick={() => void write().catch(report)}>
        <FileText />
        {t("Write a note", "写笔记")}
      </button>
    </div>
  )
  const prompts: {
    label: string
    text: string
    intent?: Intent
    scope?: ChatScope
  }[] =
    intent?.selection || intent?.timestamp
      ? [
          {
            label: t("Explain", "解释"),
            text: t("Explain this passage.", "解释这段话。"),
          },
          {
            label: t("Correct", "更正"),
            text: t("Correct this to ", "将这里更正为 "),
          },
          {
            label: t("Translate", "翻译"),
            text: t("Translate this passage into ", "将这段话翻译成 "),
          },
        ]
      : focused &&
          !intent &&
          !chat.mentions.length &&
          scope !== "transcript" &&
          scope !== "notes"
        ? [
            {
              label: t("Improve writing", "润色"),
              text: t(
                "Improve the writing in this note while preserving its meaning.",
                "润色这篇笔记，保留原意。",
              ),
              intent: { note: focused },
              scope: "focus",
            },
            {
              label: t("Shorten", "精简"),
              text: t(
                "Shorten this note while keeping key facts.",
                "精简这篇笔记，保留关键信息。",
              ),
              intent: { note: focused },
              scope: "focus",
            },
            {
              label: t("Extract tasks", "提取任务"),
              text: t(
                "List tasks, owners and deadlines in this note.",
                "列出这篇笔记中的任务、负责人及期限。",
              ),
              intent: { note: focused },
              scope: "focus",
            },
          ]
        : r.side_notes.length > 1 &&
            !intent &&
            scope !== "transcript" &&
            !chat.mentions.length
          ? [
              {
                label: t("Generate recap", "生成回顾"),
                text: t(
                  "Create a new cited recap note from my annotations.",
                  "根据旁注新建带引用的回顾笔记。",
                ),
                intent: { recap: true },
              },
              {
                label: t("Review annotations", "回顾旁注"),
                text: t(
                  "Review my side notes and list unresolved questions.",
                  "回顾我的旁注并列出未解决的问题。",
                ),
              },
            ]
          : [
              {
                label: t("Summarize", "总结"),
                text: t("Summarize the meeting.", "总结会议。"),
              },
              {
                label: t("Find action items", "查看待办"),
                text: t(
                  "List all action items with owners and deadlines.",
                  "列出全部待办事项、负责人及期限。",
                ),
              },
              ...(transcript && scope !== "notes" && !chat.mentions.length
                ? [
                    {
                      label: t("Check spelling", "检查拼写"),
                      text: t(
                        "Check this transcript for misspellings.",
                        "检查转写中的错别字和拼写错误。",
                      ),
                      intent: { proofread: true },
                    },
                  ]
                : [
                    {
                      label: t("Open questions", "待解问题"),
                      text: t(
                        "What questions are still open?",
                        "还有哪些问题未解决？",
                      ),
                    },
                  ]),
            ]
  function choosePrompt(prompt: (typeof prompts)[number]) {
    const text =
      intent?.timestamp || intent?.selection
        ? chat.text.trimEnd() + " " + prompt.text
        : prompt.text
    chat.edit({
      text,
      intent: prompt.intent ?? intent,
      scope: prompt.scope ?? chat.scope,
    })
    input.current?.focus()
  }
  const suggestions = (
    <div className="chatSuggestions">
      {prompts.map((prompt) => (
        <Suggestion key={prompt.label} onClick={() => choosePrompt(prompt)}>
          {prompt.label}
        </Suggestion>
      ))}
    </div>
  )
  function send(previous?: ChatTurn) {
    const question =
      previous?.question ??
      (intent?.proofread
        ? chat.text.trim() ||
          (intent.fullReview
            ? t(
                "Check the entire transcript for misspellings.",
                "逐段检查全部转写的拼写。",
              )
            : t(
                "Check the transcript for misspellings.",
                "检查转写中的错别字和拼写错误。",
              ))
        : [intent?.prompt, chat.text.trim()].filter(Boolean).join("\n"))
    if (!question.trim() || !ready || chat.busy || chat.loading || chat.error)
      return
    if (
      !previous &&
      lookup?.value.includes(":") &&
      (lookup.error === "multiple" ||
        (!chat.intent?.timestamp &&
          (timeBlocked || lookup.resolved === undefined)))
    ) {
      input.current?.focus()
      return report(
        timeBlocked
          ? t(
              "Use one timestamp without another attachment. Choose a source that includes the transcript.",
              "请切换到包含转写的来源，移除其他附件后引用一个时间点。",
            )
          : t(
              "Choose a transcript segment or enter a valid timestamp.",
              "请选择转写片段或输入有效时间。",
            ),
      )
    }
    const prior = previous && chat.context(previous.id)
    const mode = prior ?? intent
    if (!profile && (!mode?.proofread || mode.fullReview)) {
      setup()
      return
    }
    if (previous && (!prior || previous.stale)) {
      if (!chat.hasDraft(chat.thread)) {
        chat.draft(previous.question, previous.mentions)
        input.current?.focus()
      }
      return report(
        t(
          "Review the question and reattach the original sources before sending again.",
          "请核对问题并重新附加原来的来源，再次发送。",
        ),
      )
    }
    const context = prior ?? {
      ...intent,
      note: scope === "notes" || scope === "transcript" ? undefined : target,
      scope,
      explicitFocus: !!intent?.note || row !== undefined,
    }
    if (context.note && !sameNote(context.note, focused))
      return report(
        t("The note changed. Attach it again.", "笔记已更改，请重新附加。"),
      )
    if (
      context.row !== undefined &&
      (!context.segment ||
        (context.timestamp &&
          (context.timestamp.audio !== r.audio.file ||
            context.timestamp.correction !== r.transcript.correction)) ||
        JSON.stringify(context.segment) !==
          JSON.stringify(r.transcript.segments[context.row]))
    )
      return report(
        t("The segment changed. Select it again.", "片段已更改，请重新选择。"),
      )
    const mentions = previous?.mentions ?? chat.mentions
    if (mentions.length && context.scope !== "all" && context.scope !== "notes")
      return report(
        t(
          "Switch to a scope that includes notes.",
          "请切换到包含笔记的来源范围。",
        ),
      )
    chat.send({
      question: question.trim(),
      profile,
      previous,
      origin: { record: r, ...context },
      mentions,
    })
  }
  const other = chat.other
  function select(thread: string) {
    chat.select(thread)
    requestAnimationFrame(() => input.current?.focus())
  }
  return (
    <section className="chat" aria-label={t("Recording chat", "录音对话")}>
      <ChatWorkspace chat={chat} focusInput={() => input.current?.focus()}>
        {chat.error ? (
          <div className="chatEmpty">
            <p>{String(chat.error)}</p>
            <button onClick={chat.reload}>{t("Retry", "重试")}</button>
          </div>
        ) : chat.loading ? (
          <div className="chatEmpty">
            <LoaderCircle className="spin" />
          </div>
        ) : !chat.turns.length ? (
          <div className="chatEmpty">
            <MessageCircle />
            <h2>
              {!ready
                ? t("Start with a transcript or note", "先转写或添加笔记")
                : intent?.proofread && !profile
                  ? t("Check spelling on this device", "在本机检查拼写")
                  : profile
                    ? t(
                        "Ask about this recording",
                        "关于这段录音，你想问什么？",
                      )
                    : t(
                        "Connect a language model to start chatting",
                        "配置语言模型后即可开始对话",
                      )}
            </h2>
            {ready ? !intent && !chat.text && suggestions : sourceActions}
          </div>
        ) : (
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller>
              <MessageScrollerViewport aria-label={t("Messages", "消息")}>
                <MessageScrollerContent>
                  {chat.turns.map((turn) => (
                    <MessageScrollerItem
                      key={turn.id}
                      messageId={turn.id}
                      data-streaming={turn.status === "running" || undefined}
                      scrollAnchor
                    >
                      <Message align="end">
                        <MessageContent>
                          <Bubble>
                            <BubbleContent>
                              {turn.mentions.map((m) => (
                                <button
                                  type="button"
                                  className="sentMention"
                                  key={m.id}
                                  disabled={!r.notes.some((n) => n.id === m.id)}
                                  onClick={() => openNote(m.id)}
                                >
                                  @{m.title}
                                </button>
                              ))}
                              {questionText(turn)}
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                      <Answer
                        turn={turn}
                        assistant={assistant}
                        chat={chat}
                        createNote={createNote}
                        r={r}
                        seek={seek}
                        openNote={openNote}
                        retry={
                          !intent &&
                          !chat.busy &&
                          ready &&
                          (turn.status !== "complete" ||
                            turn === chat.turns.at(-1))
                            ? () => send(turn)
                            : undefined
                        }
                      />
                    </MessageScrollerItem>
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton
                aria-label={t("Jump to latest", "跳到最新消息")}
              >
                <ArrowDown />
              </MessageScrollerButton>
            </MessageScroller>
          </MessageScrollerProvider>
        )}
        {(intent?.selection ||
          intent?.timestamp ||
          (chat.turns.length > 0 &&
            !chat.busy &&
            !intent &&
            !chat.text &&
            !chat.mentions.length &&
            (focused || r.side_notes.length > 1))) && (
          <div className="selectionPrompts">{suggestions}</div>
        )}
        {(ready || focused) && (
          <div className="contextBar">
            {intent ? (
              <>
                {intent.timestamp && intent.segment && row !== undefined ? (
                  <button
                    type="button"
                    className="timeTarget"
                    onClick={() => assistant.reveal(row)}
                  >
                    <strong>
                      @{lookup?.value || clock(intent.segment.start)}
                    </strong>
                    <span>
                      {[intent.segment.speaker, intent.segment.text]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                ) : (
                  <div>
                    <strong>{contextLabel}</strong>{" "}
                    {intent.proofread ? (
                      <>
                        <select
                          aria-label={t("Review mode", "检查方式")}
                          value={intent.fullReview ? "full" : "quick"}
                          onChange={(e) =>
                            chat.edit({
                              intent: {
                                ...intent,
                                fullReview: e.target.value === "full",
                              },
                            })
                          }
                        >
                          <option value="quick">
                            {t("Quick check", "快速检查")}
                          </option>
                          <option value="full" disabled={!profile}>
                            {t("Full AI review", "完整 AI 检查")}
                          </option>
                        </select>{" "}
                        {intent.fullReview
                          ? t(
                              "Sends all transcript passages to the model.",
                              "将全部转写分批发送给模型。",
                            )
                          : profile
                            ? t(
                                "Finds matches locally and sends uncertain excerpts for AI review.",
                                "本地查找，仅将存疑片段发送给 AI 核对。",
                              )
                            : t("Local suggestions only.", "仅显示本地建议。")}
                      </>
                    ) : (
                      intent.selection ||
                      intent.prompt ||
                      target?.title ||
                      r.transcript.segments[row ?? -1]?.text
                    )}
                  </div>
                )}
                <Icon
                  label={t("Remove context", "移除上下文")}
                  onClick={() => {
                    if (intent.timestamp && lookup)
                      chat.edit({
                        intent: undefined,
                        text:
                          chat.text.slice(0, lookup.start) +
                          chat.text.slice(lookup.end),
                      })
                    else chat.edit({ intent: undefined })
                  }}
                >
                  <X />
                </Icon>
              </>
            ) : (
              <>
                {transcript && !chat.mentions.length && (
                  <button
                    disabled={assistant.correcting}
                    onClick={() => attach({ proofread: true })}
                  >
                    {t("Correct transcript", "更正转写")}
                  </button>
                )}
                {focused && (
                  <button onClick={() => attach({ note: focused })}>
                    {t("Edit current note", "编辑当前笔记")}
                  </button>
                )}
                {ready && (
                  <button
                    onClick={() =>
                      attach({
                        newNote: true,
                        prompt: t(
                          "Create a new note from this recording.",
                          "根据本录音新建笔记。",
                        ),
                      })
                    }
                  >
                    {t("New note", "新建笔记")}
                  </button>
                )}
                {!!r.side_notes.length && (
                  <button
                    onClick={() =>
                      attach({
                        recap: true,
                        prompt: t(
                          "Create a new cited recap note from my side notes and related segments. Cite decisions, tasks, owners and open questions.",
                          "根据旁注与相关片段创建带引用的回顾笔记。为决策、任务、负责人和待解决问题逐条标明来源。",
                        ),
                      })
                    }
                  >
                    {t("Recap", "回顾")}
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {ready || chat.answering ? (
          <ChatPrompt
            key={chat.thread}
            lookup={timeBlocked ? undefined : lookup}
            segments={r.transcript.segments}
            pick={chooseTime}
            notes={scope === "all" || scope === "notes" ? r.notes : []}
            mentions={chat.mentions}
            input={input}
            value={chat.text}
            label={t("Ask about this recording", "询问此录音")}
            placeholder={
              intent?.proofread
                ? t(
                    "Specify a term or send to check spelling…",
                    "输入要更正的词，或直接发送以检查拼写…",
                  )
                : transcript && r.transcript.segments.length && !timeBlocked
                  ? noteCount && scope === "all"
                    ? t(
                        "Ask, @mention a note or use @00:14…",
                        "提问、@ 引用笔记或用 @00:14 引用片段…",
                      )
                    : t(
                        "Ask or reference a segment with @00:14…",
                        "提问或用 @00:14 引用片段…",
                      )
                  : noteCount && (scope === "all" || scope === "notes")
                    ? t(
                        "Ask a question or @mention a note…",
                        "提问或用 @ 引用笔记…",
                      )
                    : t("Ask about this recording…", "询问此录音…")
            }
            onChange={(text, mentions) => {
              if (text.includes("@") && !lookup) snapshot(playback.current)
              if (
                chat.intent?.timestamp &&
                timestampToken(text)?.value !== lookup?.value
              ) {
                chat.edit({ text, intent: undefined })
              } else chat.draft(text, mentions)
            }}
            onSend={() => send()}
            footer={
              other && (
                <button
                  type="button"
                  className="link"
                  onClick={() => select(other)}
                >
                  {t("View the reply in progress", "查看正在生成的回答")}
                </button>
              )
            }
          >
            {!intent?.proofread &&
              !intent?.selection &&
              Object.keys(scopes).length > 1 && (
                <select
                  className="sourceScope"
                  value={scope}
                  aria-label={t("Chat sources", "对话来源")}
                  title={
                    scope === "all"
                      ? t("Choose chat sources", "选择对话来源")
                      : t(
                          "Only selected sources will be sent, without chat history.",
                          "仅发送所选来源，不含对话历史。",
                        )
                  }
                  onChange={(e) =>
                    chat.edit({ scope: e.target.value as ChatScope })
                  }
                >
                  {Object.entries(scopes).map(([id, label]) => (
                    <option
                      key={id}
                      value={id}
                      disabled={
                        !!chat.mentions.length &&
                        (id === "transcript" || id === "focus")
                      }
                    >
                      {label}
                    </option>
                  ))}
                </select>
              )}
            {profile ? (
              <>
                <QuickProfile kind="llm" profiles={prefs.llm} />
                <button
                  type="button"
                  className="plain destination"
                  onClick={setup}
                  title={[warning, profile.url, profile.model]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  {warning && (
                    <ShieldAlert className="danger" aria-label={warning} />
                  )}
                  <span>
                    {profile.model} · {destination.host}
                  </span>
                </button>
              </>
            ) : (
              <button type="button" className="link" onClick={setup}>
                {t("Set up language model", "配置语言模型")}
              </button>
            )}
            {chat.answering ? (
              <button
                type="button"
                className="primary send"
                aria-label={t("Stop reply", "停止回答")}
                onClick={chat.stop}
              >
                <Square fill="currentColor" />
              </button>
            ) : (
              <button
                className="primary send"
                type="submit"
                disabled={
                  (!chat.text.trim() &&
                    !intent?.prompt &&
                    !intent?.proofread) ||
                  (!profile && (!intent?.proofread || intent.fullReview)) ||
                  chat.busy ||
                  chat.loading ||
                  !!chat.error
                }
                aria-label={t("Send", "发送")}
              >
                <ArrowUp />
              </button>
            )}
          </ChatPrompt>
        ) : (
          chat.turns.length > 0 && (
            <div className="chatMissing">{sourceActions}</div>
          )
        )}
      </ChatWorkspace>
    </section>
  )
}
