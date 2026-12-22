import { useId, useRef, useState, type ComponentProps } from "react"
import { FileText, X } from "lucide-react"
import { PromptInput } from "@/components/ai-elements/prompt-input"
import { useText, type Activity, type Mention, type Note } from "./api"

export function ChatPrompt({
  notes,
  mentions,
  onChange,
  ...props
}: Omit<ComponentProps<typeof PromptInput>, "onChange"> & {
  notes: Note[]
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
  const [selected, select] = useState(0)
  const composing = useRef(false)
  const results = match
    ? notes.filter(
        (n) =>
          n.body.trim() &&
          !mentions.some((m) => m.id === n.id) &&
          n.title.toLocaleLowerCase().includes(match.query),
      )
    : []
  const open =
    !!match &&
    !!notes.length &&
    props.value.slice(match.start, match.start + 1) === "@"
  function search(area: HTMLTextAreaElement) {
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
    select(0)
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
              aria-label={t("Saved notes", "已保存笔记")}
            >
              {!results.length && (
                <small>{t("No matching notes", "无匹配笔记")}</small>
              )}
              {results.map((n, i) => (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={list + i}
                  aria-selected={i === selected}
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
          open && results[selected] ? list + selected : undefined,
        onBlur: () => setMatch(undefined),
        onCompositionStart: () => {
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
            setMatch(undefined)
          } else if (
            results.length &&
            (e.key === "ArrowDown" || e.key === "ArrowUp")
          ) {
            e.preventDefault()
            const i =
              (selected + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
              results.length
            select(i)
            document
              .getElementById(list + i)
              ?.scrollIntoView({ block: "nearest" })
          } else if (
            results[selected] &&
            !e.shiftKey &&
            (e.key === "Enter" || e.key === "Tab")
          ) {
            e.preventDefault()
            add(results[selected])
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
    select: t("Choosing sources…", "选择来源中…"),
    retry_answer: t("Retrying empty answer…", "回答为空，正在重试…"),
    retry_review: t("Retrying empty review batch…", "本批次结果为空，正在重试…"),
    limited: t("Partial coverage", "仅查看了部分来源"),
    list_notes: t("Listed notes", "查看笔记列表"),
    read_note: t("Read note", "读取笔记"),
    read_focus: t("Read focused content", "读取当前内容"),
    read_transcript: t("Read transcript", "读取转写"),
    read_side_notes: t("Read side notes", "读取旁注"),
    search_recording: t("Searched recording", "搜索录音"),
    review_recording: t("Reviewing batches", "分批阅读"),
    answer: t("Preparing answer", "整理回答"),
    fallback: t("Local retrieval", "本地检索"),
  }
  const label = (step: Activity) =>
    [
      labels[step.action],
      step.action === "answer" ? "" : step.detail,
      step.total
        ? step.count + "/" + step.total
        : step.count
          ? t(
              " · " + step.count + (step.count === 1 ? " result" : " results"),
              " · " + step.count + " 条结果",
            )
          : "",
    ]
      .filter(Boolean)
      .join(" ")
  const fallback = steps.some((s) => s.action === "fallback")
  const reads = steps.filter(
    (s) => !["answer", "fallback", "select"].includes(s.action),
  )
  const partial = steps.some((s) => s.action === "limited")
  return (
    <details className="toolActivity">
      <summary>
        {fallback && t("Local retrieval · ", "本地检索 · ")}
        {partial && t("Partial coverage · ", "仅查看部分来源 · ")}
        {live
          ? label(steps[steps.length - 1])
          : t("Source activity", "来源记录")}
      </summary>
      {reads.map((step, i) => (
        <div key={i}>{label(step)}</div>
      ))}
    </details>
  )
}
