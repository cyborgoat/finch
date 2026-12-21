import type { Assistant } from "./Assistant"
import { ChangeReview } from "./ChangeReview"
import { proposals, sameNote } from "./proposals"
import { useEffect, useRef, useState } from "react"
import {
  ArrowDown,
  X,
  ArrowUp,
  AudioLines,
  BookOpen,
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
      : t("Transcript", "转写") +
        (segment
          ? " · " + (segment.approximate ? "≈" : "") + clock(segment.start)
          : "")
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
  const editing = /^\s*(?:```(?:json)?\s*)?\{\s*"changes"/.test(turn.answer)
  const changes =
    editing && turn.status === "complete" && proposals(turn.answer)
  const review = chat.reviews?.[turn.id]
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
        return s
          ? "[" + (s.approximate ? "≈" : "") + clock(s.start) + "]"
          : match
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
      changes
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
            {changes ? (
              <ChangeReview
                changes={changes}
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
  const intent = assistant.intent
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
  useEffect(() => {
    if (intent) input.current?.focus()
  }, [intent])
  const contextLabel =
    row !== undefined
      ? t("Segment · ", "片段 · ") +
        clock(r.transcript.segments[row]?.start ?? 0)
      : intent?.recap
        ? t("Cited recap", "引用回顾")
        : intent?.selection
          ? t("Selected text", "所选文字")
          : intent?.note
            ? t("Current note including draft", "当前笔记及草稿")
            : undefined
  const sourceLabel = [
    r.side_notes.length
      ? t(
          r.side_notes.length === 1
            ? "1 side note"
            : r.side_notes.length + " side notes",
          r.side_notes.length + " 条旁注",
        )
      : "",
    transcript ? t("Transcript", "转写") : "",
    noteCount
      ? t(
          noteCount + (noteCount === 1 ? " note" : " notes"),
          noteCount + " 篇笔记",
        )
      : "",
  ]
    .filter(Boolean)
    .join(" · ")
  const [preferredScope, chooseScope] = useState<ChatScope>("all")
  const scopes: Partial<Record<ChatScope, string>> = {
    all: sourceLabel || contextLabel,
  }
  const hasNotes = noteCount > 0 || r.side_notes.length > 0
  if (transcript && hasNotes && !intent?.note && row === undefined) {
    if (!intent?.recap) scopes.transcript = t("Transcript only", "仅转写")
    scopes.notes = t("Notes only", "仅笔记和旁注")
  }
  if ((target || row !== undefined) && (transcript || hasNotes)) {
    scopes.focus =
      row !== undefined
        ? t("This segment and its side note", "仅此片段及其旁注")
        : intent?.selection
          ? t("Selected text only", "仅选区")
          : t("Current note only", "仅当前笔记")
  }
  const scope: ChatScope = scopes[preferredScope] ? preferredScope : "all"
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
  const prompts = [
    t("What decisions were made?", "做出了哪些决定？"),
    t(
      "What are the next steps and who owns them?",
      "接下来要做什么？由谁负责？",
    ),
    transcript && noteCount
      ? t(
          "Where do my notes differ from the transcript?",
          "我的笔记与转写有哪些出入？",
        )
      : t("What questions are still open?", "还有哪些问题未解决？"),
  ]
  function send(previous?: ChatTurn) {
    const question =
      previous?.question ??
      [intent?.prompt, chat.text.trim()].filter(Boolean).join("\n")
    if (!question.trim() || !ready || chat.busy || chat.loading || chat.error)
      return
    if (!profile) {
      setup()
      return
    }
    if (!previous && intent?.note && !sameNote(intent.note, focused))
      return report(
        t("The note changed. Attach it again.", "笔记已更改，请重新附加。"),
      )
    if (
      !previous &&
      row !== undefined &&
      (!intent?.segment ||
        JSON.stringify(intent.segment) !==
          JSON.stringify(r.transcript.segments[row]))
    )
      return report(
        t("The segment changed. Select it again.", "片段已更改，请重新选择。"),
      )
    const note =
      scope === "notes" || scope === "transcript" ? undefined : target
    const mentions = previous?.mentions ?? chat.mentions
    if (mentions.length && scope !== "all" && scope !== "notes")
      return report(
        t(
          "Switch to a scope that includes notes.",
          "请切换到包含笔记的来源范围。",
        ),
      )
    const origin = {
      record: r,
      ...intent,
      note,
      scope,
      explicitFocus: !!intent?.note || row !== undefined,
    }
    chat.send({
      question: question.trim(),
      profile,
      previous,
      origin,
      typed: chat.text,
      mentions,
      onStart: previous ? undefined : assistant.clear,
    })
  }
  const other = chat.other
  function select(thread: string) {
    chat.select(thread)
    input.current?.focus()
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
                : profile
                  ? t("Ask about this recording", "关于这段录音，你想问什么？")
                  : t(
                      "Connect a language model to start chatting",
                      "配置语言模型后即可开始对话",
                    )}
            </h2>
            {ready ? (
              <div className="chatSuggestions">
                {prompts.map((prompt) => (
                  <Suggestion
                    key={prompt}
                    onClick={() => {
                      chat.draft(prompt)
                      input.current?.focus()
                    }}
                  >
                    {prompt}
                  </Suggestion>
                ))}
              </div>
            ) : (
              sourceActions
            )}
          </div>
        ) : (
          <MessageScrollerProvider
            autoScroll
            key={chat.thread}
            defaultScrollPosition="end"
          >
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
                              {turn.question}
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
        {(ready || focused) && (
          <div className="contextBar">
            {intent ? (
              <>
                <div>
                  <strong>{contextLabel}</strong>{" "}
                  {intent.prompt ||
                    intent.selection?.slice(0, 100) ||
                    target?.title ||
                    r.transcript.segments[row ?? -1]?.text}
                </div>
                <Icon
                  label={t("Remove context", "移除上下文")}
                  onClick={assistant.clear}
                >
                  <X />
                </Icon>
              </>
            ) : (
              <>
                {focused && (
                  <button onClick={() => assistant.ask({ note: focused })}>
                    {t("Edit current note", "编辑当前笔记")}
                  </button>
                )}
                {ready && (
                  <button
                    onClick={() =>
                      assistant.ask({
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
                  <button onClick={assistant.recap}>
                    {t("Recap", "回顾")}
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {row !== undefined && !intent?.prompt && (
          <div className="contextBar">
            <button
              onClick={() =>
                assistant.ask({
                  row,
                  prompt: t("Explain this segment.", "解释此片段。"),
                })
              }
            >
              {t("Explain", "解释")}
            </button>
            <button
              onClick={() =>
                assistant.ask({
                  row,
                  prompt: t("Summarize this segment.", "总结此片段。"),
                })
              }
            >
              {t("Summarize", "总结")}
            </button>
            <button
              onClick={() =>
                assistant.ask({
                  row,
                  prompt: t(
                    "Create or update the side note for this segment.",
                    "创建或更新此片段的旁注。",
                  ),
                })
              }
            >
              {t("Write side note", "写旁注")}
            </button>
          </div>
        )}
        {ready || chat.answering ? (
          <ChatPrompt
            key={chat.thread}
            notes={scope === "all" || scope === "notes" ? r.notes : []}
            mentions={chat.mentions}
            input={input}
            value={chat.text}
            label={t("Ask about this recording", "询问此录音")}
            placeholder={
              noteCount && (scope === "all" || scope === "notes")
                ? t(
                    "Ask a question or @mention a note…",
                    "提问或用 @ 引用笔记…",
                  )
                : t("Ask about this recording…", "询问此录音…")
            }
            onChange={chat.draft}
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
            <small className="sourceScope">
              <BookOpen />
              {Object.keys(scopes).length > 1 ? (
                <select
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
                  onChange={(e) => chooseScope(e.target.value as ChatScope)}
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
              ) : (
                sourceLabel || contextLabel
              )}
            </small>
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
                  (!chat.text.trim() && !intent?.prompt) ||
                  !profile ||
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
