import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { Minus, Plus } from "lucide-react"
import { call, clock, type AudioData, useText } from "./api"
import { Icon } from "./controls"
import { timeEntry, waveformBars, windowStart } from "./waveformMath"

function precise(at: number) {
  return clock(at) + "." + Math.floor((at % 1) * 10)
}

export function PlayerClock({
  time,
  duration,
  compact,
  seek,
}: {
  time: number
  duration: number
  compact: boolean
  seek: (at: number) => void
}) {
  const t = useText()
  const [text, change] = useState<string>()
  const label = t("Jump to time", "跳转到时间")
  const at = text === undefined ? undefined : timeEntry(text, duration)
  return (
    <div className="playerTime">
      {text === undefined ? (
        <button
          className="plain playerClock"
          title={label}
          aria-label={label + " · " + clock(time)}
          onClick={() => change(clock(time))}
        >
          {clock(time)}
        </button>
      ) : (
        <>
          <input
            autoFocus
            aria-label={label}
            aria-invalid={at === undefined}
            value={text}
            onFocus={(e) => e.target.select()}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === "Escape") {
                e.preventDefault()
                e.stopPropagation()
                change(undefined)
              }
              if (e.key === "Enter" && at !== undefined) {
                e.preventDefault()
                seek(at)
                change(undefined)
              }
            }}
            onBlur={() => change(undefined)}
          />
          {at === undefined && (
            <small role="status">MM:SS / HH:MM:SS · ≤ {clock(duration)}</small>
          )}
        </>
      )}
      {!compact && text === undefined && <em>/ {clock(duration)}</em>}
    </div>
  )
}

function usePeaks(
  audio: AudioData,
  start: number,
  span: number,
  compact: boolean,
) {
  const { file, duration, peaks } = audio
  const recent = useRef(new Map<string, number[]>())
  const [detail, setDetail] = useState<{
    start: number
    span: number
    file: string
    peaks: number[]
  }>()
  useEffect(() => {
    if (compact || span > duration / 8 || span <= 0) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const cache = recent.current
        const key = JSON.stringify([file, start, span])
        const values =
          cache.get(key) ??
          (await call("waveform_peaks", {
            file,
            start,
            end: Math.min(duration, start + span),
          }))
        if (!current || !values.length) return
        if (cache.size >= 8) cache.delete(cache.keys().next().value!)
        cache.set(key, values)
        setDetail({ file, start, span, peaks: values })
      } catch {
        /* Keep the overview available if a preview has moved or closed. */
      }
    }, 110)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [compact, duration, file, start, span])
  return useMemo(() => {
    if (compact || !duration) return []
    const precise =
      detail &&
      detail.start === start &&
      detail.span === span &&
      detail.file === file
    const values = precise
      ? waveformBars(detail.peaks, 0, 1, 190)
      : waveformBars(peaks, start / duration, (start + span) / duration, 190)
    const maximum = Math.max(0.01, ...values)
    return values.map(
      (n) => Math.max(4, 100 * Math.pow(n / maximum, 0.65)) + "%",
    )
  }, [compact, detail, file, peaks, duration, start, span])
}

export function Waveform({
  audio,
  time,
  compact,
  markers,
  selection,
  seek,
  positionRequest,
}: {
  audio: AudioData
  time: number
  compact: boolean
  markers?: number[]
  selection?: [number, number]
  seek: (at: number) => void
  positionRequest?: { at: number }
}) {
  const t = useText()
  const { duration } = audio
  const track = useRef<HTMLDivElement>(null)
  const [view, setView] = useState(() => {
    const span = selection
      ? Math.min(duration, Math.max(20, (selection[1] - selection[0]) * 1.5))
      : duration
    return {
      start: selection
        ? windowStart((selection[0] + selection[1] - span) / 2, span, duration)
        : 0,
      span,
      follow: true,
    }
  })
  const span = compact ? duration : view.span
  const start = compact ? 0 : view.start
  const end = start + span
  const [hover, show] = useState<number>()
  const [drag, setDrag] = useState<number>()
  const [seen, setSeen] = useState(positionRequest)
  if (seen !== positionRequest) {
    setSeen(positionRequest)
    if (positionRequest) {
      const { at } = positionRequest
      setView({
        ...view,
        follow: true,
        start:
          at < view.start || at > view.start + view.span
            ? windowStart(at - view.span / 2, view.span, duration)
            : view.start,
      })
    }
  } else if (
    !compact &&
    drag === undefined &&
    view.follow &&
    (time < start || time > end)
  ) {
    const next = windowStart(time - span * 0.15, span, duration)
    if (next !== start) setView({ ...view, start: next })
  }
  const bars = usePeaks(audio, start, span, compact)
  const fraction = (time - start) / span
  const preview =
    drag ??
    (hover !== undefined && hover >= start && hover <= end ? hover : undefined)
  const minimum = Math.min(5, duration)
  const hits = useMemo(() => {
    if (!markers?.length || !span) return []
    const bins = new Set<number>()
    for (const at of markers)
      if (at >= start && at <= end)
        bins.add(Math.round(((at - start) * 1000) / span))
    return Array.from(bins)
  }, [markers, start, span, end])
  function zoom(factor: number) {
    const width = Math.max(minimum, Math.min(duration, span * factor))
    const at = time >= start && time <= end ? time : (start + end) / 2
    setView({
      start: windowStart(at - width / 2, width, duration),
      span: width,
      follow: time === at || width === duration,
    })
    show(undefined)
  }
  useEffect(() => {
    const el = track.current
    if (!el || compact || span >= duration) return
    function wheel(e: WheelEvent) {
      const delta = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
      if (!delta || (!e.shiftKey && Math.abs(delta) < Math.abs(e.deltaY)))
        return
      e.preventDefault()
      const scale =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el!.clientWidth : 1
      const offset = (span * scale * delta) / Math.max(1, el!.clientWidth)
      setView((prev) => ({
        ...prev,
        follow: false,
        start: windowStart(prev.start + offset, span, duration),
      }))
      show(undefined)
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [compact, span, duration])
  function point(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return (
      start +
      span *
        Math.max(
          0,
          Math.min(1, (e.clientX - box.left) / Math.max(box.width, 1)),
        )
    )
  }
  const fit = t("Fit", "全览")
  return (
    <>
      {!compact && (
        <div className="waveScale">
          <div className="waveTicks" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i}>
                {(span < 8 ? precise : clock)(start + (span * i) / 4)}
              </span>
            ))}
          </div>
          {duration > minimum && (
            <div className="zoomControls">
              <Icon
                label={t("Zoom out", "缩小")}
                disabled={span >= duration}
                onClick={() => zoom(2)}
              >
                <Minus />
              </Icon>
              <button
                className="plain"
                title={t("Show whole recording", "显示整段录音")}
                disabled={span >= duration}
                onClick={() => zoom(duration / span)}
              >
                {fit}
              </button>
              <Icon
                label={t("Zoom in", "放大")}
                disabled={span <= minimum}
                onClick={() => zoom(0.5)}
              >
                <Plus />
              </Icon>
            </div>
          )}
        </div>
      )}
      <div
        ref={track}
        className={compact ? "slimSeek" : "wave"}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(point(e))
        }}
        onPointerMove={(e) => {
          if (!e.isPrimary) return
          if (e.currentTarget.hasPointerCapture(e.pointerId)) setDrag(point(e))
          else show(point(e))
        }}
        onPointerLeave={() => show(undefined)}
        onPointerCancel={() => {
          setDrag(undefined)
          show(undefined)
        }}
        onLostPointerCapture={() => setDrag(undefined)}
        onPointerUp={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const at = point(e)
          setDrag(undefined)
          show(undefined)
          seek(at)
        }}
      >
        {selection &&
          span > 0 &&
          selection[0] < end &&
          selection[1] > start &&
          selection[1] > selection[0] && (
            <span
              className="waveSelection"
              aria-hidden
              style={{
                left: Math.max(0, (100 * (selection[0] - start)) / span) + "%",
                right: Math.max(0, (100 * (end - selection[1])) / span) + "%",
              }}
            />
          )}
        {compact ? (
          <span style={{ width: 100 * fraction + "%" }} />
        ) : (
          fraction >= 0 &&
          fraction <= 1 && (
            <span className="playhead" style={{ left: 100 * fraction + "%" }} />
          )
        )}
        {bars.map((height, i) => (
          <i
            key={i}
            className={(i + 0.5) / bars.length <= fraction ? "played" : ""}
            style={{ height }}
          />
        ))}
        {hits.map((bin) => (
          <b
            key={bin}
            className="waveHit"
            aria-hidden
            style={{ left: Math.min(99.8, bin / 10) + "%" }}
          />
        ))}
        {preview !== undefined && (
          <>
            <b
              className="previewLine"
              style={{ left: (100 * (preview - start)) / span + "%" }}
            />
            <output
              style={{
                left:
                  "clamp(42px," +
                  (100 * (preview - start)) / span +
                  "%,100% - 42px)",
              }}
            >
              {precise(preview)}
            </output>
          </>
        )}
        <input
          aria-label={t("Seek", "跳转")}
          type="range"
          min={0}
          max={duration}
          step=".01"
          value={time}
          aria-valuetext={precise(time)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault()
              seek(
                time + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 15 : 1),
              )
            }
          }}
          onChange={(e) => seek(e.currentTarget.valueAsNumber)}
        />
      </div>
      {!compact && span < duration && (
        <input
          className="wavePan"
          style={
            {
              "--viewport": Math.max(2, (span / duration) * 100) + "%",
            } as React.CSSProperties
          }
          type="range"
          aria-label={t("Pan waveform", "平移波形")}
          min="0"
          max={duration - span}
          step="any"
          value={start}
          aria-valuetext={clock(start) + " – " + clock(end)}
          onChange={(e) =>
            setView({
              start: e.currentTarget.valueAsNumber,
              span,
              follow: false,
            })
          }
        />
      )}
    </>
  )
}
