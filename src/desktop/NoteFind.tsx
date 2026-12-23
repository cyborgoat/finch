import { useLayoutEffect, useState, type RefObject } from "react"
import { ChevronUp, ChevronDown, X, Search } from "lucide-react"
import { Icon } from "./controls"
import { useText } from "./api"

// Search rendered prose, without inserting markup into the Markdown editor.
export function NoteFind({
  value,
  update,
  scroll,
  body,
}: {
  value: string
  update: (value?: string) => void
  scroll: RefObject<HTMLDivElement | null>
  body: string
}) {
  const t = useText()
  const [matches, setMatches] = useState<Range[]>([])
  const [index, select] = useState(0)
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const roots = scroll.current
        ?.closest(".notes")
        ?.querySelectorAll(".noteTitle, .notePreview")
      const ranges: Range[] = []
      if (roots && value.trim()) {
        const pattern = new RegExp(
          value.trim().replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"),
          "giu",
        )
        for (const root of roots) {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
          let node
          while ((node = walker.nextNode())) {
            for (const match of (node.textContent ?? "").matchAll(pattern)) {
              const range = new Range()
              range.setStart(node, match.index)
              range.setEnd(node, match.index + match[0].length)
              ranges.push(range)
            }
          }
        }
      }
      setMatches(ranges)
      select(0)
      if (!CSS.highlights) return
      const all = new Highlight()
      for (const range of ranges) all.add(range)
      CSS.highlights.set("finch-results", all)
    })
    return () => {
      cancelAnimationFrame(frame)
      CSS.highlights?.delete("finch-results")
    }
  }, [value, body, scroll])
  useLayoutEffect(() => {
    const range = matches[index]
    const pane = scroll.current
    if (!range || !pane) return
    if (CSS.highlights)
      CSS.highlights.set("finch-current", new Highlight(range))
    // The title is fixed above the scrolling note body.
    if (pane.contains(range.startContainer)) {
      const top =
        range.getBoundingClientRect().top - pane.getBoundingClientRect().top
      if (top < 0 || top > pane.clientHeight - 32)
        pane.scrollBy({ top: top - pane.clientHeight / 2 })
    }
    return () => {
      CSS.highlights?.delete("finch-current")
    }
  }, [matches, index, scroll])
  const move = (by: number) =>
    matches.length && select((index + by + matches.length) % matches.length)
  const label = t("Find in note", "在笔记中查找")
  return (
    <div className="search transcriptFind noteFind" role="search">
      <Search />
      <input
        autoFocus
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === "Escape") update()
          if (e.key === "Enter") move(e.shiftKey ? -1 : 1)
        }}
      />
      <span role="status">
        {value.trim() &&
          (matches.length
            ? index + 1 + " / " + matches.length
            : t("No matches", "无匹配项"))}
      </span>
      <Icon
        label={t("Previous match", "上一个匹配项")}
        disabled={!matches.length}
        onClick={() => move(-1)}
      >
        <ChevronUp />
      </Icon>
      <Icon
        label={t("Next match", "下一个匹配项")}
        disabled={!matches.length}
        onClick={() => move(1)}
      >
        <ChevronDown />
      </Icon>
      <Icon label={t("Close search", "关闭查找")} onClick={() => update()}>
        <X />
      </Icon>
    </div>
  )
}
