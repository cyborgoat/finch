import { useRef, useState, type ReactNode } from "react"
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  BookOpen,
  Check,
  Copy,
  FileText,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Square,
  ShieldAlert,
} from "lucide-react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"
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
  type RecordingData,
  type Settings,
  type ChatTurn,
} from "./api"
import { ChatWorkspace } from "./ChatWorkspace"
import { Icon } from "./controls"
import { QuickProfile } from "./Profiles"
import "./chat.css"

type Sources = {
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
}

function Citation({ code, r, seek, openNote }: Sources & { code: string }) {
  const t = useText()
  const i = Number(code.slice(1)) - 1
  const note = code.startsWith("N") ? r.notes[i] : undefined
  const segment = code.startsWith("T") ? r.transcript.segments[i] : undefined
  const plain =
    code === "T0" && !r.transcript.segments.some((s) => s.text.trim())
  const text = note?.body || segment?.text || (plain ? r.transcript.text : "")
  if (!text.trim() || (!note && !r.transcript.text.trim()))
    return (
      <small className="badSource">
        {t("Source unavailable", "来源不可用")}
      </small>
    )
  const label = note
    ? t("Note · ", "笔记 · ") + (note.title || t("Untitled note", "无标题笔记"))
    : t("Transcript", "转写") +
      (segment
        ? " · " + (segment.approximate ? "≈" : "") + clock(segment.start)
        : "")
  const preview =
    (segment?.speaker ? segment.speaker + " · " : "") +
    text.trim().slice(0, 280)
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={100}
        render={
          <button
            type="button"
            className="citation"
            aria-label={label}
            aria-description={preview}
            onClick={() => {
              if (note) openNote(note.id)
              else if (segment) seek(segment.start)
            }}
          />
        }
      >
        {label}
      </HoverCardTrigger>
      <HoverCardContent side="top">
        <strong>{label}</strong>
        <p>
          {preview}
          {text.length > 280 ? "…" : ""}
        </p>
      </HoverCardContent>
    </HoverCard>
  )
}

function Answer({
  turn,
  r,
  seek,
  openNote,
  retry,
}: Sources & { turn: ChatTurn; retry?: () => void }) {
  const t = useText()
  const [copied, setCopied] = useState(false)
  const live = turn.status === "running"
  const incomplete = turn.status !== "complete" && !live
  const markdown = turn.answer.replace(
    /\[\[([TN]\d+)\]\]/g,
    (_, id: string) => "[" + id + "](#finch-" + id + ")",
  )
  async function copy() {
    await navigator.clipboard.writeText(
      turn.answer.replace(/\[\[([TN])(\d+)\]\]/g, (match, kind, num) => {
        if (turn.stale) return match
        const i = Number(num) - 1
        if (kind === "N" && r.notes[i])
          return "[" + t("Note", "笔记") + " · " + r.notes[i].title + "]"
        const s = r.transcript.segments[i]
        if (kind === "T" && s)
          return "[" + (s.approximate ? "≈" : "") + clock(s.start) + "]"
        return match
      }),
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
        <div className="chatMarkdown">
          <Markdown
            skipHtml
            remarkPlugins={[remarkGfm]}
            components={{
              img: () => null,
              a: ({ href, children }) => {
                const code = href?.match(/^#finch-([TN]\d+)$/)?.[1]
                if (!code) return <>{children}</>
                if (turn.stale || live)
                  return <span className="sourceRef">[{code}]</span>
                return (
                  <Citation code={code} r={r} seek={seek} openNote={openNote} />
                )
              },
            }}
          >
            {markdown}
          </Markdown>
          {live && (
            <small role="status">
              <LoaderCircle className="spin" />
              {t("Answering…", "正在回答…")}
            </small>
          )}
        </div>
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

function Suggestion({
  children,
  onClick,
}: {
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button className="chatSuggestion" onClick={onClick}>
      {children}
      <ArrowUp />
    </button>
  )
}

export default function Chat({
  r,
  updated,
  prefs,
  seek,
  openNote,
  setup,
  transcribe,
  write,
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
  const ready = transcript || noteCount > 0
  const sourceLabel = [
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
    const question = previous?.question ?? chat.text
    if (!question.trim() || !ready || chat.busy || chat.loading || chat.error)
      return
    if (!profile) {
      setup()
      return
    }
    chat.send({ question: question.trim(), profile, previous })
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
                      scrollAnchor
                    >
                      <Message align="end">
                        <MessageContent>
                          <Bubble>
                            <BubbleContent>{turn.question}</BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                      <Answer
                        turn={turn}
                        r={r}
                        seek={seek}
                        openNote={openNote}
                        retry={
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
        {ready || chat.answering ? (
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault()
              send()
            }}
          >
            <InputGroup>
              <InputGroupTextarea
                ref={input}
                rows={2}
                value={chat.text}
                aria-label={t("Ask about this recording", "询问此录音")}
                placeholder={t("Ask about this recording…", "询问此录音…")}
                onChange={(e) => chat.draft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <div className="chatTools">
                <small>
                  <BookOpen />
                  {sourceLabel}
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
                      !chat.text.trim() ||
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
              </div>
            </InputGroup>
            {other && (
              <button
                type="button"
                className="link"
                onClick={() => select(other)}
              >
                {t("View the reply in progress", "查看正在生成的回答")}
              </button>
            )}
          </form>
        ) : (
          chat.turns.length > 0 && (
            <div className="chatMissing">{sourceActions}</div>
          )
        )}
      </ChatWorkspace>
    </section>
  )
}
