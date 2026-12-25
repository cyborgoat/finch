import { labels } from "./labels"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { Menu } from "./controls"
import {
  Copy,
  Ellipsis,
  MessageCircle,
  Pencil,
  Search,
  StickyNote,
} from "lucide-react"
import { clock, report, useText, type RecordingData } from "./api"
import { toast } from "sonner"

export type ChatRequest = {
  id: string
  proofread?: boolean
  showActive?: boolean
  row?: number
  selection?: string
}

type Choice = {
  compact: boolean
  row?: number
  text: string
  start: number
  rect: DOMRect
}

export function TranscriptSelection({
  panel,
  record,
  ask,
  edit,
  variants,
  annotate,
}: {
  panel: RefObject<HTMLDivElement | null>
  record: RecordingData
  ask: (request: ChatRequest) => void
  edit: (row?: number, range?: [number, number]) => void
  variants: (text: string) => void
  annotate: (row: number) => void
}) {
  const t = useText()
  const [choice, show] = useState<Choice>()
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = panel.current
    if (!root) return
    function dismiss() {
      show(undefined)
    }
    function inspect() {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return dismiss()
      const range = selection.getRangeAt(0)
      const parent =
        range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : (range.startContainer as Element)
      const line = parent?.closest<HTMLElement>("[data-transcript-text]")
      if (!line || !root?.contains(line) || !line.contains(range.endContainer))
        return dismiss()
      const text = selection.toString()
      if (!text.trim()) return dismiss()
      const prefix = range.cloneRange()
      prefix.selectNodeContents(line)
      prefix.setEnd(range.startContainer, range.startOffset)
      const row = line.closest<HTMLElement>("[data-row]")?.dataset.row
      show({
        compact: (root?.clientWidth ?? innerWidth) < 520,
        text,
        start: prefix.toString().length,
        row: row === undefined ? undefined : Number(row),
        rect: range.getBoundingClientRect(),
      })
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") dismiss()
      if (e.shiftKey && e.key.startsWith("Arrow")) inspect()
    }
    function outside(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) dismiss()
    }
    root.addEventListener("pointerup", inspect)
    document.addEventListener("pointerdown", outside)
    document.addEventListener("keyup", key)
    root.addEventListener("scroll", dismiss)
    window.addEventListener("resize", dismiss)
    return () => {
      root.removeEventListener("pointerup", inspect)
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("keyup", key)
      root.removeEventListener("scroll", dismiss)
      window.removeEventListener("resize", dismiss)
    }
  }, [panel])
  useLayoutEffect(() => {
    const el = menu.current
    if (!el || !choice) return
    const { rect } = choice
    el.style.left =
      Math.max(
        8,
        Math.min(
          innerWidth - el.offsetWidth - 8,
          rect.left + (rect.width - el.offsetWidth) / 2,
        ),
      ) + "px"
    el.style.top = Math.max(8, rect.top - el.offsetHeight - 6) + "px"
  }, [choice])
  if (!choice) return null
  const { text, row, start } = choice
  const segment =
    row === undefined ? undefined : record.transcript.segments[row]
  if (
    (segment?.text ?? record.transcript.text).slice(
      start,
      start + text.length,
    ) !== text
  )
    return null
  const copy = segment
    ? t("Copy with timestamp", "复制并附上时间")
    : t("Copy", "复制")
  const extra = (
    <>
      {row !== undefined && (
        <button onClick={() => annotate(row)}>
          <StickyNote />
          {record.side_notes.some((n) => n.row === row)
            ? t("Edit side note", "编辑旁注")
            : t("Add side note", "添加旁注")}
        </button>
      )}
      <button
        aria-label={copy}
        title={copy}
        onClick={() =>
          void navigator.clipboard
            .writeText(
              (segment ? "[" + clock(segment.start) + "] " : "") + text,
            )
            .then(() => toast.success(t("Copied", "已复制")))
            .catch(report)
        }
      >
        <Copy />
        {choice.compact && copy}
      </button>
    </>
  )
  return createPortal(
    <div
      className={
        choice.rect.top > innerHeight - 120
          ? "selectionTools openUp"
          : "selectionTools"
      }
      ref={menu}
      role="group"
      aria-label={t("Selected text", "选中文本")}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        if ((e.target as Element).closest(".menu > button")) return
        window.getSelection()?.removeAllRanges()
        show(undefined)
      }}
    >
      <button onClick={() => ask({ id: record.id, row, selection: text })}>
        <MessageCircle />
        {labels.askFinch}
      </button>
      <button onClick={() => edit(row, [start, start + text.length])}>
        <Pencil />
        {t("Edit text", "编辑文字")}
      </button>
      {Array.from(text.trim()).length <= 100 &&
        /[\p{L}\p{N}]/u.test(text) &&
        !/[\r\n]/.test(text.trim()) && (
          <button onClick={() => variants(text.trim())}>
            <Search />
            {labels.findVariants}
          </button>
        )}
      {choice.compact ? (
        <Menu label={t("More actions", "更多操作")} icon={<Ellipsis />}>
          {extra}
        </Menu>
      ) : (
        extra
      )}
    </div>,
    document.body,
  )
}
