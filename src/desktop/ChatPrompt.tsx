import { useId, useRef, useState, type ComponentProps } from "react"
import { Clock, FileText, X } from "lucide-react"
import { PromptInput } from "@/components/ai-elements/prompt-input"
import type { TimestampLookup } from "./transcriptTimeline"
import {
  clock,
  useText,
  type Segment,
  type Activity,
  type Mention,
  type Note,
} from "./api"

export function ChatPrompt({
  notes,
  lookup,
  segments,
  pick,
  mentions,
  onChange,
  ...props
}: Omit<ComponentProps<typeof PromptInput>, "onChange"> & {
  notes: Note[]
  lookup?: TimestampLookup
  segments: Segment[]
  pick: (row: number) => void
  mentions: Mention[]
  onChange: (text: string, refs?: Mention[]) => void
}) {
  const t = useText()
  const list = useId()
  const [match, setMatch] = useState<{
    start: number
    end: number
    query: string
  }>()
  const [selection, select] = useState<number>()
  const composing = useRef(false)
  const [showTime, show] = useState(false)
  const times =
    lookup &&
    (lookup.rows.length > 0 || lookup.value.includes(":")) &&
    showTime &&
    (lookup.resolved === undefined || lookup.end === props.value.length)
  const results =
    match && !lookup?.value.includes(":")
      ? notes.filter(
          (n) =>
            n.body.trim() &&
            !mentions.some((m) => m.id === n.id) &&
            n.title.toLocaleLowerCase().includes(match.query),
        )
      : []
  const open =
    times ||
    ((!lookup || !lookup.rows.length) &&
      !!match &&
      !!notes.length &&
      props.value.slice(match.start, match.start + 1) === "@")
  const timeRows = times
    ? results.length
      ? lookup.rows.slice(0, 2)
      : lookup.rows
    : []
  const size = timeRows.length + results.length
  // In silence or an overlap, Enter alone must never guess a target.
  const selected =
    selection ??
    (times && lookup.value.includes(":") && lookup.resolved === undefined
      ? -1
      : 0)
  function choose(i: number) {
    if (i < timeRows.length) {
      show(false)
      setMatch(undefined)
      pick(timeRows[i])
    } else if (results[i - timeRows.length]) add(results[i - timeRows.length])
  }
  function search(area: HTMLTextAreaElement) {
    show(!composing.current)
    select(undefined)
    const end = area.selectionStart
    const m = area.value
      .slice(0, end)
      .match(/(?:^|[^a-zA-Z0-9._+-])@([^@\n]{0,80})$/u)
    if (composing.current || !m || end !== area.selectionEnd)
      return setMatch(undefined)
    setMatch({
      start: end - m[1].length - 1,
      end,
      query: m[1].toLocaleLowerCase(),
    })
  }
  function add(note: Note) {
    if (!match) return
    const text =
      props.value.slice(0, match.start) + props.value.slice(match.end)
    setMatch(undefined)
    onChange(text, [...mentions, { id: note.id, title: note.title }])
    requestAnimationFrame(() => {
      props.input.current?.focus()
      props.input.current?.setSelectionRange(match.start, match.start)
    })
  }
  return (
    <PromptInput
      {...props}
      onChange={onChange}
      beforeInput={
        <>
          {mentions.length > 0 && (
            <div className="noteMentions">
              {mentions.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  title={m.title}
                  aria-label={t("Remove @", "移除 @") + m.title}
                  onClick={() =>
                    onChange(
                      props.value,
                      mentions.filter((n) => n.id !== m.id),
                    )
                  }
                >
                  <span>@{m.title}</span>
                  <X size={12} />
                </button>
              ))}
            </div>
          )}
          {open && (
            <div
              className="mentionOptions"
              role="listbox"
              id={list}
              aria-label={
                times
                  ? t("Transcript segments and notes", "转写片段和笔记")
                  : t("Saved notes", "已保存笔记")
              }
            >
              {times && (
                <>
                  <small className="timeHint">
                    {lookup.error === "range"
                      ? t("Time outside this recording", "时间超出录音范围")
                      : lookup.error === "multiple"
                        ? t(
                            "Use one timestamp per message",
                            "每条消息只可引用一个时间点",
                          )
                        : lookup.error === "missing"
                          ? t(
                              "No timed transcript available",
                              "暂无带时间的转写",
                            )
                          : lookup.error === "format" ||
                              !lookup.value.includes(":")
                            ? t(
                                "Type MM:SS or HH:MM:SS, or choose a turn",
                                "输入 分:秒 或 时:分:秒，或选择片段",
                              )
                            : lookup.resolved === undefined
                              ? t("Choose the exact segment", "请选择具体片段")
                              : t(
                                  "Matching segment and nearby turns",
                                  "匹配的片段和附近发言",
                                )}
                  </small>
                  {timeRows.map((row, i) => {
                    const s = segments[row]
                    return (
                      <button
                        type="button"
                        role="option"
                        tabIndex={-1}
                        id={list + i}
                        aria-selected={i === selected}
                        key={row}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(i)}
                      >
                        <Clock size={15} />
                        <span>
                          {clock(s.start)} – {clock(s.end)} ·{" "}
                          {s.speaker || "T" + (row + 1)}
                          <small>{s.text.trim().slice(0, 96)}</small>
                        </span>
                      </button>
                    )
                  })}
                </>
              )}
              {!times && !results.length && (
                <small>{t("No matching notes", "无匹配笔记")}</small>
              )}
              {results.map((n, i) => (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={list + timeRows.length + i}
                  aria-selected={timeRows.length + i === selected}
                  key={n.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(n)}
                >
                  <FileText size={15} />
                  <span>
                    {n.title || t("Untitled", "无标题")}
                    <small>{n.body.trim().slice(0, 96)}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      }
      textareaProps={{
        "aria-autocomplete": "list",
        "aria-controls": open ? list : undefined,
        "aria-activedescendant":
          open && selected >= 0 && selected < size
            ? list + selected
            : undefined,
        onFocus: () => show(true),
        onBlur: () => {
          show(false)
          setMatch(undefined)
        },
        onCompositionStart: () => {
          show(false)
          composing.current = true
          setMatch(undefined)
        },
        onCompositionEnd: (e) => {
          composing.current = false
          search(e.currentTarget)
        },
        onSelect: (e) => search(e.currentTarget),
        onInput: (e) => search(e.currentTarget),
        onKeyDown: (e) => {
          if (
            !open ||
            composing.current ||
            e.nativeEvent.isComposing ||
            e.keyCode === 229
          )
            return
          if (e.key === "Escape") {
            e.stopPropagation()
            e.preventDefault()
            show(false)
            setMatch(undefined)
          } else if (size && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault()
            const i =
              selected < 0
                ? e.key === "ArrowDown"
                  ? 0
                  : size - 1
                : (selected + (e.key === "ArrowDown" ? 1 : -1) + size) % size
            select(i)
            document
              .getElementById(list + i)
              ?.scrollIntoView({ block: "nearest" })
          } else if (
            selected >= 0 &&
            selected < size &&
            !e.shiftKey &&
            (e.key === "Enter" || e.key === "Tab")
          ) {
            if (
              times &&
              lookup.resolved !== undefined &&
              selection === undefined &&
              e.key === "Enter" &&
              props.value.slice(0, lookup.start).trim()
            )
              return
            e.preventDefault()
            choose(selected)
          }
        },
      }}
    />
  )
}

export function ToolActivity({
  steps,
  live,
}: {
  steps: Activity[]
  live: boolean
}) {
  const t = useText()
  const labels: Record<string, string> = {
    read_passage: t("Read passage", "已读取片段"),
    read_timeline: t("Checked timeline", "已查看时间线"),
    read_notes: t("Read notes", "已读取笔记"),
    find_speaker: t("Found speaker turns", "已查找发言片段"),
    speaker_statistics: t("Checked speaking time", "已核对发言时长"),
    count_occurrences: t("Counted occurrences", "已统计次数"),
    find_quotes: t("Looked up quotes", "已查找原话"),
    recall_conversation: t("Checked earlier messages", "已查看先前消息"),
    followup: t("Rechecked earlier sources", "已重新核对先前来源"),
    select: t("Choosing sources…", "选择来源中…"),
    retry_answer: t("Retrying empty answer…", "回答为空，正在重试…"),
    retry_review: t("Retrying…", "正在重试…"),
    list_notes: t("Listed notes", "查看笔记列表"),
    read_note: t("Read note", "读取笔记"),
    read_focus: t("Read focused content", "读取当前内容"),
    read_transcript: t("Read transcript", "读取转写"),
    read_side_notes: t("Read side notes", "读取旁注"),
    search_recording: t("Searched recording", "搜索录音"),
    proofread: t("Checking transcript", "检查转写"),
    similar: t("Included similar matches", "包含相似匹配"),
    matches: t("Local matches", "本地匹配"),
    classify: t("Checking spelling", "检查拼写"),
    local_review: t(
      "Some matches could not be checked.",
      "部分匹配未能完成检查。",
    ),
    review_recording: t("Reading sources", "读取来源"),
    answer: t("Preparing answer", "整理回答"),
    fallback: t("Local retrieval", "本地检索"),
  }
  const label = (step: Activity) =>
    [
      labels[step.action],
      step.action === "answer" ? "" : step.detail,
      !step.total && step.count
        ? t(
            " · " + step.count + (step.count === 1 ? " result" : " results"),
            " · " + step.count + " 条结果",
          )
        : "",
    ]
      .filter(Boolean)
      .join(" ")
  const current = live ? steps.at(-1) : undefined
  const reads = steps.filter(
    (s) =>
      s !== current &&
      ![
        "answer",
        "propose_changes",
        "retry_tool",
        "waiting_model",
        "retry_answer",
        "select",
        "local_review",
        "deep",
        "review_recording",
        "proofread",
        "classify",
        "retry_review",
      ].includes(s.action),
  )
  if (!reads.length && !steps.some((s) => s.action === "local_review"))
    return null
  return (
    <details className="toolActivity">
      <summary>
        {steps.some((s) => s.action === "local_review") &&
          labels.local_review + " "}
        {t("Source activity", "来源记录")}
      </summary>
      {reads.map((step, i) => (
        <div key={i}>{label(step)}</div>
      ))}
    </details>
  )
}

export function ChatProgress({
  steps,
  writing,
  editing,
  reviewing,
  stopping,
}: {
  steps?: Activity[]
  writing?: boolean
  editing?: boolean
  reviewing?: boolean
  stopping?: boolean
}) {
  const t = useText()
  if (stopping)
    return <small role="status">{t("Stopping…", "正在停止…")}</small>
  const step = steps?.at(-1)
  const action = step?.action ?? ""
  const labels: Record<string, string> = {
    select: t("Choosing sources", "正在选择来源"),
    search_recording: t("Searching recording", "正在搜索录音"),
    read_focus: t("Reading selection", "正在阅读选中内容"),
    read_passage: t("Reading passages", "正在阅读片段"),
    read_timeline: t("Checking timeline", "正在查看时间线"),
    read_notes: t("Reading notes", "正在阅读笔记"),
    find_speaker: t("Finding speaker turns", "正在查找发言片段"),
    speaker_statistics: t("Checking speaking time", "正在核对发言时长"),
    count_occurrences: t("Counting occurrences", "正在统计次数"),
    find_quotes: t("Finding quotes", "正在查找原话"),
    recall_conversation: t("Checking earlier messages", "正在查看先前消息"),
    propose_changes: t("Preparing changes", "正在准备更改"),
    review_recording: t("Reading sources", "正在阅读来源"),
    waiting_model: t("Waiting for the model", "正在等待模型"),
    fallback: t("Checking matches", "正在核对匹配项"),
    answer: t("Preparing answer", "正在整理回答"),
  }
  const deep =
    steps?.some((s) => s.action === "deep") &&
    ["deep", "review_recording", "proofread"].includes(action)
  const label = writing
    ? t("Writing reply", "正在回答")
    : action.startsWith("retry")
      ? t("Retrying", "正在重试")
      : deep
        ? t(
            "Checking the full sources. This may take a while.",
            "正在查看完整来源，可能需要一些时间。",
          )
        : reviewing || ["proofread", "matches", "classify"].includes(action)
          ? t("Checking spelling", "正在检查拼写")
          : editing
            ? labels.propose_changes
            : (labels[action] ?? t("Preparing", "正在准备"))
  return (
    <div className="chatProgress" role="status">
      <span className="chatDots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className={writing ? "sr-only" : undefined}>{label}</span>
      {step && step.total > 1 && !writing && (
        <span aria-hidden="true">
          {step.count}/{step.total}
        </span>
      )}
    </div>
  )
}
