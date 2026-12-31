import { labels } from "./labels"
import type { Assistant } from "./Assistant"
import { CorrectionReview } from "./CorrectionReview"
import { ChangeReview } from "./ChangeReview"
import {
  correctionBatch,
  proposals,
  remainingCorrections,
  sameNote,
  type Intent,
} from "./proposals"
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
  Plus,
  SpellCheck,
  StickyNote,
} from "lucide-react"
import {
  MarkdownContent,
  mapProse,
} from "@/components/documents/MarkdownContent"
import { Reasoning } from "@/components/ai-elements/reasoning"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { ChatPrompt, ToolActivity, ChatProgress } from "./ChatPrompt"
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
  providerMessage,
  spellingFailure,
  report,
  useText,
  type Note,
  type ChatScope,
  type RecordingData,
  type Settings,
  type ChatTurn,
} from "./api"
import { ChatWorkspace } from "./ChatWorkspace"
import { Icon, Menu } from "./controls"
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
      playLabel={
        segment || (side && !side.replaced)
          ? t("Play from here", "从这里播放")
          : undefined
      }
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
  const current = chat.live?.id === turn.id ? chat.live : undefined
  const working =
    !!current && !current.stopping && !current.settled && !current.confirming
  const review = chat.review(turn.id)
  const quick = review?.quick
  const checking = chat.checking === turn.id
  const reviewing = !!quick && (working || checking) && !quick.stopped
  const contextError = chat.contextError(turn.id)
  const dismissed = !!quick && review?.decisions.batch === "rejected"
  const thinking =
    !quick && !!turn.thinking?.trim() && working && !turn.answer.trim()
  const incomplete = turn.status !== "complete" && !live
  const failure = spellingFailure(
    contextError ? { ...turn, status: "failed", error: contextError } : turn,
  )
  const edits = quick?.edits
  const discarded = quick?.discarded
  const applied = quick?.applied
  const hasApplied = !!applied && Object.keys(applied).length > 0
  const batch = useMemo(() => {
    if (edits) return remainingCorrections(edits, discarded, applied)
    if (turn.status === "complete" || failure?.count)
      return correctionBatch(turn.answer)
  }, [edits, discarded, applied, turn.status, turn.answer, failure?.count])
  const emptyReview = batch?.length === 0
  const editing =
    !!quick ||
    turn.answer.startsWith('{"corrections":') ||
    /^\s*(?:```(?:json)?\s*)?\{\s*"changes"/.test(turn.answer)
  const changes =
    !batch && editing && turn.status === "complete" && proposals(turn.answer)
  const source = review?.origin.record
  const staleReview =
    quick && source
      ? source.audio.file !== r.audio.file ||
        (applied ? quick.revision : source.transcript.correction) !==
          r.transcript.correction ||
        (turn.stale && !hasApplied)
      : turn.stale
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
        {staleReview && !review?.decisions.batch && (
          <small>
            {t(
              "Sources changed since this answer. Links are disabled.",
              "回答后来源已更改，链接已停用。",
            )}
          </small>
        )}
        {!!turn.activity?.length && !dismissed && (
          <ToolActivity
            steps={turn.activity}
            live={working && !thinking && !turn.answer}
          />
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
            {dismissed ? (
              <small>{t("Discarded", "已放弃")}</small>
            ) : emptyReview && !hasApplied ? (
              reviewing ? null : (
                <small role="status">
                  {t("No corrections remaining.", "没有待处理的更正。")}
                </small>
              )
            ) : batch ? (
              <CorrectionReview
                edits={batch}
                review={review}
                stale={staleReview}
                reviewing={reviewing}
                checkContext={
                  turn.spelling &&
                  !turn.stale &&
                  !chat.checking &&
                  chat.checkContext
                    ? () => void chat.checkContext?.(turn.id)
                    : undefined
                }
                stopContext={
                  checking ? () => chat.stopContext(turn.id) : undefined
                }
                current={hasApplied && !staleReview ? r : undefined}
                applied={
                  quick
                    ? (keys, revision, undone) =>
                        chat.applied(turn.id, keys, revision, undone)
                    : undefined
                }
                assistant={assistant}
                seek={seek}
                decide={(keys, status) => chat.decide(turn.id, keys, status)}
                discard={
                  quick
                    ? (key) => chat.decide(turn.id, key, "discarded")
                    : undefined
                }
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
          </div>
        )}
        {working && !thinking && (
          <ChatProgress
            steps={turn.activity}
            writing={!!turn.answer && !editing}
            editing={editing && !quick}
            reviewing={reviewing}
          />
        )}
        {current?.stopping && !current.settled && (
          <small role="status">{t("Stopping…", "正在停止…")}</small>
        )}
        {contextError && !failure && (
          <small className="danger" role="alert">
            {providerMessage(contextError, t)}
          </small>
        )}
        {failure && (
          <div className="spellingFailure">
            <span role="alert">
              <strong>
                {t(
                  failure.count === 1
                    ? "1 match wasn’t checked."
                    : failure.count + " matches weren’t checked.",
                  "有 " + failure.count + " 处匹配未完成检查。",
                )}
              </strong>{" "}
              {providerMessage(failure.reason, t)}
            </span>
            {retry && !contextError && (
              <button onClick={retry} type="button">
                <RotateCcw />
                {t("Retry spelling check", "重新检查拼写")}
              </button>
            )}
          </div>
        )}
        {incomplete && !failure && !review?.decisions.batch && (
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
          {turn.answer && !live && !dismissed && !emptyReview && (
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
          {retry && !failure && !live && !review?.decisions.batch && (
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
  const input = useRef<HTMLTextAreaElement>(null)
  const profile = activeProfile(prefs.llm)?.profile
  const chat = useChats(r, updated, profile)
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
    if (action.showActive) {
      const target = chat.live?.thread ?? chat.starting
      if (target) chat.select(target)
    } else if (action.proofread || action.selection) {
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
    requestAnimationFrame(() => input.current?.focus())
  }
  const contextLabel =
    row !== undefined
      ? t("Segment · ", "片段 · ") +
        clock(r.transcript.segments[row]?.start ?? 0)
      : intent?.selection
        ? t("Selected text", "选中文本")
        : intent?.recap
          ? t("Recap side notes", "回顾旁注")
          : intent?.newNote
            ? t("Draft a note", "起草笔记")
            : intent?.note
              ? t("Current note including draft", "当前笔记及草稿")
              : undefined
  const scopes: Partial<Record<ChatScope, string>> = {
    all: t("All sources", "全部来源"),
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
                label: t("Summarize in Chat", "在对话中总结"),
                text: t("Summarize the meeting.", "总结会议。"),
              },
              {
                label: t("Find action items", "查看待办"),
                text: t(
                  "List all action items with owners and deadlines.",
                  "列出全部待办事项、负责人及期限。",
                ),
              },
              {
                label: t("Open questions", "待解问题"),
                text: t(
                  "What questions are still open?",
                  "还有哪些问题未解决？",
                ),
              },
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
        ? chat.text.trim() || t(...labels.checkSpelling)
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
    if (!profile) {
      setup()
      return
    }
    // A manual spelling retry starts a new check against the current
    // transcript. Keep the prior review, including applied/discarded rows.
    const recheck =
      previous &&
      spellingFailure(previous) &&
      prior &&
      (prior.scope === "transcript" || prior.scope === "all") &&
      !prior.note &&
      !prior.explicitFocus &&
      prior.row === undefined &&
      !previous.mentions.length
    if (previous && (!prior || (previous.stale && !recheck))) {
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
      preserveReview: !!(recheck && previous?.answer),
      origin: { record: r, ...context },
      mentions,
    })
  }
  const canMention = !!noteCount && (scope === "all" || scope === "notes")
  const canReferenceTime =
    transcript && !!r.transcript.segments.length && !timeBlocked
  const hint = intent?.proofread
    ? undefined
    : canReferenceTime && canMention
      ? t(
          "Type @ for notes or @00:14 for a moment.",
          "输入 @ 引用笔记，或用 @00:14 引用片段。",
        )
      : canReferenceTime
        ? t("Use @00:14 to reference a moment.", "用 @00:14 引用片段。")
        : canMention
          ? t("Type @ to reference a note.", "输入 @ 引用笔记。")
          : ""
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
        ) : !chat.turns.length && chat.preparing ? (
          <div className="chatEmpty">
            <ChatProgress stopping={chat.stopping} />
          </div>
        ) : !chat.turns.length ? (
          <div className="chatEmpty">
            {intent?.proofread ? <SpellCheck /> : <MessageCircle />}
            <h2>
              {!ready
                ? t("Start with a transcript or note", "先转写或添加笔记")
                : profile && intent?.proofread
                  ? t(...labels.checkSpelling)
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
            {ready ? (
              profile ? (
                !intent && !chat.text && suggestions
              ) : (
                <button onClick={setup}>
                  {t("Set up language model", "配置语言模型")}
                </button>
              )
            ) : (
              sourceActions
            )}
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
                  {chat.preparing && (
                    <MessageScrollerItem messageId="preparing" scrollAnchor>
                      <ChatProgress stopping={chat.stopping} />
                    </MessageScrollerItem>
                  )}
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
        {(ready || focused) && intent && !intent.proofread && (
          <div className="contextBar">
            {intent.timestamp && intent.segment && row !== undefined ? (
              <button
                type="button"
                className="timeTarget"
                onClick={() => assistant.reveal(row)}
              >
                <strong>@{lookup?.value || clock(intent.segment.start)}</strong>
                <span>
                  {[intent.segment.speaker, intent.segment.text]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            ) : (
              <div>
                <strong>{contextLabel} </strong>
                {intent.selection ||
                  intent.prompt ||
                  target?.title ||
                  r.transcript.segments[row ?? -1]?.text}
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
          </div>
        )}
        {ready || chat.answering ? (
          <ChatPrompt
            key={chat.thread}
            lookup={timeBlocked ? undefined : lookup}
            segments={r.transcript.segments}
            pick={chooseTime}
            notes={canMention ? r.notes : []}
            mentions={chat.mentions}
            input={input}
            value={chat.text}
            label={
              intent?.proofread
                ? t("Preferred spelling or instructions", "正确拼写或检查要求")
                : t("Ask about this recording", "询问此录音")
            }
            placeholder={
              intent?.proofread
                ? t("Add instructions (optional)…", "补充要求（可选）…")
                : intent?.selection || intent?.timestamp
                  ? t("Ask about this selection…", "针对选中的内容提问…")
                  : intent?.note
                    ? t("Describe your edits…", "描述想要的修改…")
                    : intent?.prompt
                      ? t("Add instructions (optional)…", "补充要求（可选）…")
                      : t(
                          "Ask about this recording…",
                          "关于这段录音，你想问什么？",
                        )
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
              other ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => select(other)}
                >
                  {t("View the reply in progress", "查看正在生成的回答")}
                </button>
              ) : (
                !chat.text &&
                hint && <small className="promptHint">{hint}</small>
              )
            }
          >
            {intent?.proofread && (
              <button
                type="button"
                className="spellingMode"
                aria-pressed="true"
                title={t("Turn off spelling check", "取消拼写检查")}
                onClick={() => {
                  chat.edit({ intent: undefined })
                  input.current?.focus()
                }}
              >
                <SpellCheck aria-hidden="true" />
                <span>{t(...labels.checkSpelling)}</span>
                <X aria-hidden="true" />
              </button>
            )}
            {!intent && (ready || focused) && (
              <Menu label={t("Chat actions", "对话操作")} icon={<Plus />}>
                {transcript && !chat.mentions.length && (
                  <button
                    type="button"
                    disabled={assistant.correcting}
                    onClick={() => attach({ proofread: true })}
                  >
                    <SpellCheck />
                    {t(...labels.checkSpelling)}
                  </button>
                )}
                {focused && (
                  <button
                    type="button"
                    onClick={() => attach({ note: focused })}
                  >
                    <NotebookPen />
                    {t("Edit current note", "编辑当前笔记")}
                  </button>
                )}
                {ready && (
                  <button
                    type="button"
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
                    <FileText />
                    {t("Draft a note", "起草笔记")}
                  </button>
                )}
                {!!r.side_notes.length && (
                  <button
                    type="button"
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
                    <StickyNote />
                    {t("Recap side notes", "回顾旁注")}
                  </button>
                )}
              </Menu>
            )}
            {!intent?.proofread &&
              !intent?.selection &&
              Object.keys(scopes).length > 1 && (
                <select
                  className="sourceScope"
                  value={scope}
                  aria-label={t("Chat sources", "对话来源")}
                  title={t("Choose chat sources", "选择对话来源")}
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
            <QuickProfile kind="llm" profiles={prefs.llm} manage={setup} />
            {chat.answering ? (
              <button
                type="button"
                className="primary send"
                aria-label={t("Stop reply", "停止回答")}
                disabled={chat.stopping}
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
                  !profile ||
                  chat.busy ||
                  chat.loading ||
                  !!chat.error
                }
                aria-label={
                  intent?.proofread
                    ? t("Start spelling check", "开始检查拼写")
                    : t("Send", "发送")
                }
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
