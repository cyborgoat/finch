import { memo, useState, type ReactNode } from "react"
import { ChevronDown, Ellipsis, Pause, Play, UserRoundPlus } from "lucide-react"
import { clock, useText, type Segment } from "./api"
import { segmentSeparator, type Turn } from "./transcriptTimeline"
import type { PlaybackRequest } from "./Player"

export type TurnPopup = {
  anchor: HTMLButtonElement
  mode: "assign" | "actions" | "manage" | "rename"
  first: number
  last: number
}

// Keep the original row around every text anchor even in a flowing paragraph.
export const TranscriptTurn = memo(function TranscriptTurn({
  turn,
  segments,
  active,
  playing,
  clip,
  color,
  lines,
  extra,
  disabled,
  open,
  seek,
}: {
  turn: Turn
  segments: Segment[]
  active: number
  playing: boolean
  clip?: PlaybackRequest
  color?: number
  lines: Map<number, ReactNode[]>
  extra?: Map<number, { before?: ReactNode; after: ReactNode; sideId?: string }>
  disabled: boolean
  open: (popup: TurnPopup) => void
  seek: (at: number, end?: number) => void
}) {
  const t = useText()
  const [expanded, setExpanded] = useState(false)
  const { first, last, end } = turn
  const count = last - first + 1
  const details = count > 1 && expanded
  function controls(i: number, child = false) {
    const s = segments[i]
    const to = child ? s.end : end
    const range = { first: i, last: child ? i : last }
    const current =
      playing &&
      (clip
        ? clip.at === s.start && clip.end === to
        : active >= i && active <= range.last)
    const label = current
      ? t("Pause", "暂停")
      : child
        ? t("Play segment", "播放片段")
        : t("Play turn", "播放发言")
    return (
      <div className="turnHeader">
        <button
          className="stamp turnPlay"
          aria-label={label + " · " + clock(s.start)}
          title={
            label +
            " · " +
            (s.approximate ? t("Estimated timing · ", "估算时间 · ") : "") +
            clock(s.start) +
            " – " +
            clock(to)
          }
          onClick={() => seek(s.start, to)}
        >
          {current ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
          {clock(s.start)}
        </button>
        <button
          className="speaker"
          disabled={disabled}
          title={
            child
              ? t("Assign this segment", "指定此片段的说话人")
              : t("Assign this turn", "指定本次发言的说话人")
          }
          onClick={(e) =>
            open({ anchor: e.currentTarget, mode: "assign", ...range })
          }
        >
          {s.speaker ? (
            <>
              <i />
              <span>{s.speaker}</span>
            </>
          ) : (
            <>
              <UserRoundPlus />
              <span>{t("Assign speaker", "指定说话人")}</span>
            </>
          )}
          <ChevronDown />
        </button>
        {!s.text && <small>{clock(to - s.start)}</small>}
        {!child && count > 1 && (
          <button
            className="plain segmentToggle"
            aria-expanded={details}
            onClick={() => setExpanded(!details)}
          >
            {t(count + " segments", count + " 个片段")} <ChevronDown />
          </button>
        )}
        <button
          className="icon moreTurn"
          aria-label={t("Turn actions", "发言操作")}
          title={t("Turn actions", "发言操作")}
          onClick={(e) =>
            open({ anchor: e.currentTarget, mode: "actions", ...range })
          }
        >
          <Ellipsis />
        </button>
      </div>
    )
  }
  const rows = []
  for (let i = first; i <= last; i++) {
    const s = segments[i]
    const item = extra?.get(i)
    rows.push(
      <div
        className="segmentAnchor"
        data-row={i}
        key={i}
        data-side-id={item?.sideId}
        data-active={i === active}
        aria-current={i === active ? "time" : undefined}
      >
        {details
          ? controls(i, true)
          : i > first
            ? segmentSeparator(segments[i - 1], s)
            : null}
        {item?.before ??
          (s.text && (
            <span
              data-transcript-text
              title={count > 1 ? clock(s.start) : undefined}
            >
              {lines.get(i) ?? s.text}
            </span>
          ))}
        {item?.after}
      </div>,
    )
  }
  return (
    <article
      data-color={color}
      className="speakerTurn"
      data-current={active >= 0}
    >
      {controls(first)}
      <div className={"turnBody" + (details ? " split" : "")}>{rows}</div>
    </article>
  )
})
