import { useRef, useState, type ReactNode } from "react"
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  BookOpen,
  Check,
  Copy,
  Ellipsis,
  FileText,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Square,
  Trash2,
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
  clock,
  report,
  useText,
  type RecordingData,
  type Settings,
  type ChatTurn,
} from "./api"
import { Icon, Menu, Picker, Rename } from "./controls"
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
                  : turn.error ||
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
  const [renaming, rename] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const profile = prefs.llm[0]
  const noteCount = r.notes.filter((note) => note.body.trim()).length
  const transcript = !!r.transcript.text.trim()
  const ready = transcript || noteCount > 0
  const title =
    chat.threads.find((item) => item.id === chat.thread)?.title ||
    chat.turns[0]?.question ||
    t("New chat", "新对话")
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
    <div className="row">
      <button disabled={r.job?.status === "running"} onClick={transcribe}>
        <AudioLines />
        {t("Transcribe recording", "转写录音")}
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
      <header>
        {chat.threads.length ? (
          <Picker
            label={t("Conversation", "对话")}
            value={chat.thread}
            title={title}
            options={[
              ...(!chat.threads.some((c) => c.id === chat.thread)
                ? [[chat.thread, title] as const]
                : []),
              ...chat.threads.map(
                (c) => [c.id, c.title || t("New chat", "新对话")] as const,
              ),
            ]}
            onChange={select}
          />
        ) : (
          <h2>{title}</h2>
        )}
        {chat.thread && (
          <button className="plain" onClick={() => select("")}>
            <Plus />
            {t("New chat", "新对话")}
          </button>
        )}
        {chat.thread && (
          <Menu label={t("Chat options", "对话选项")} icon={<Ellipsis />}>
            <button onClick={() => rename(true)}>
              <Pencil />
              {t("Rename", "重命名")}
            </button>
            <button
              disabled={chat.answering}
              className="danger"
              onClick={() => void chat.remove().catch(report)}
            >
              <Trash2 />
              {t("Delete chat", "删除对话")}
            </button>
          </Menu>
        )}
      </header>
      {renaming && (
        <Rename
          initial={title}
          title={t("Rename chat", "重命名对话")}
          close={() => rename(false)}
          save={(value) =>
            chat
              .rename(value)
              .then(() => rename(false))
              .catch(report)
          }
        />
      )}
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
            {ready
              ? t("Ask about this recording", "关于这段录音，你想问什么？")
              : t("Start with a transcript or note", "先转写或添加笔记")}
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
                    title={profile.url + " · " + profile.model}
                  >
                    <span>
                      {profile.model} · {new URL(profile.url).host}
                    </span>
                  </button>
                </>
              ) : (
                <button type="button" className="link" onClick={setup}>
                  {t("Set up AI model", "设置 AI 模型")}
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
    </section>
  )
}
