import { Play } from "lucide-react"
import { useRef, useState, useMemo, type ReactNode } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { RememberSpelling } from "./Vocabulary"
import type { Review } from "./chatSession"
import type { Assistant } from "./Assistant"
import { clock, report, useText } from "./api"
import {
  correctionBodies,
  correctionChecked,
  occurrence,
  originalText,
  type Correction,
} from "./proposals"

function excerpt(text: string, e: Correction) {
  const end = e.start + e.before.length
  const left = Math.max(0, e.start - 55)
  const right = end + 55
  return (
    <>
      {left > 0 && "…"}
      {text.slice(left, e.start)}
      <del>{e.before}</del> <ins>{e.after}</ins>
      {text.slice(end, right)}
      {right < text.length && "…"}
    </>
  )
}

type Row = { key: string; group: Correction[]; edit?: Correction }
function ReviewList({
  rows,
  render,
}: {
  rows: Row[]
  render: (row: Row) => ReactNode
}) {
  // The virtualizer exposes mutable scroll and measurement state.
  "use no memo"
  const list = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/incompatible-library -- isolated above with "use no memo", no virtualizer state escapes.
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    getItemKey: (i) => rows[i].key,
    estimateSize: (i) => (rows[i].edit ? 66 : 40),
    overscan: 6,
  })
  return (
    <div className="correctionGroups" ref={list}>
      <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
        {virtual.getVirtualItems().map((item) => (
          <div
            key={item.key}
            data-index={item.index}
            ref={virtual.measureElement}
            style={{
              position: "absolute",
              width: "100%",
              top: 0,
              transform: "translateY(" + item.start + "px)",
            }}
          >
            {render(rows[item.index])}
          </div>
        ))}
      </div>
    </div>
  )
}
export function CorrectionReview({
  edits,
  review,
  stale,
  assistant,
  seek,
  decide,
  discard,
  stopReview,
}: {
  edits: Correction[]
  stopReview?: () => void
  review?: Review
  stale: boolean
  assistant: Pick<Assistant, "correcting" | "applyCorrections" | "reveal">
  seek: (seconds: number) => void
  decide: (keys: string | string[], status: "accepted" | "rejected") => void
  discard?: (key: string) => void
}) {
  const t = useText()
  const sources = {
    exact: t("Selected text", "指定原文"),
    format: t("Formatting", "格式"),
    vocabulary: t("Vocabulary", "词汇表"),
    spelling: t("Similar spelling", "相似拼写"),
    sound: t("Similar sound", "相似读音"),
    dictionary: t("Common typo", "常见拼写错误"),
    consistency: t("Recurring spelling", "常用拼写"),
    repeat: t("Possible repetition", "疑似重复"),
    ai: t("AI reviewed", "AI 已核对"),
  }
  const [pending, setPending] = useState(false)
  const record = review?.origin.record
  const status = review?.decisions.batch
  const locked = pending || stale || !!status || !record
  const rows = useMemo(() => {
    const groups = new Map<string, Correction[]>()
    for (const e of edits) {
      const key = JSON.stringify([e.before, e.after, e.source === "repeat"])
      const group = groups.get(key) ?? []
      group.push(e)
      groups.set(key, group)
    }
    const rows: Row[] = []
    for (const [key, group] of groups) {
      rows.push({ key, group })
      if (record)
        for (const edit of group)
          rows.push({ key: occurrence(edit), group, edit })
    }
    return rows
  }, [edits, record])
  function checked(e: Correction) {
    return correctionChecked(e, review?.decisions, review?.quick)
  }
  function confidence(e: Correction) {
    const verdict = review?.quick?.verdicts[occurrence(e)]
    if (verdict === "keep")
      return t("AI suggests keeping the original", "AI 建议保留原文")
    if (verdict === "correct") return t("AI confirmed", "AI 已确认")
    const local = e.source && sources[e.source]
    if (e.certain || e.source === "repeat") return local
    const status =
      stopReview && !verdict
        ? t("Reviewing…", "AI 核对中…")
        : t("Check in context", "请核对上下文")
    return [local, status].filter(Boolean).join(" · ")
  }
  const selected = edits.filter(checked)
  async function apply() {
    if (locked || !record || !selected.length) return
    const bodies = correctionBodies(record, selected)
    if (!bodies)
      return report(
        t("The transcript changed. Ask again.", "转写已更改，请重新提问。"),
      )
    setPending(true)
    stopReview?.()
    try {
      if (await assistant.applyCorrections(record, bodies))
        decide(["batch", ...selected.map(occurrence)], "accepted")
    } catch (e) {
      report(e)
    } finally {
      setPending(false)
    }
  }
  function render({ key, group, edit: e }: Row) {
    if (e && record) {
      const segment = record.transcript.segments[e.id - 1]
      return (
        <div key={occurrence(e)} className="correctionLine">
          <input
            type="checkbox"
            disabled={locked}
            checked={checked(e)}
            aria-label={[
              segment && clock(segment.start),
              e.before + " → " + e.after,
            ]
              .filter(Boolean)
              .join(" · ")}
            onChange={(event) =>
              decide(
                occurrence(e),
                event.target.checked ? "accepted" : "rejected",
              )
            }
          />
          <div>
            {segment && (
              <button
                className="plain"
                disabled={stale}
                title={[t("Play from here", "从这里播放"), segment.speaker]
                  .filter(Boolean)
                  .join(" · ")}
                onClick={() => {
                  seek(segment.start)
                  assistant.reveal(e.id - 1)
                }}
              >
                <Play />
                {clock(segment.start)}
              </button>
            )}
            {excerpt(originalText(record, e.id) ?? "", e)}
            <small>
              {confidence(e)}
              {discard && !locked && (
                <button className="link" onClick={() => discard(occurrence(e))}>
                  {t("Discard", "放弃")}
                </button>
              )}
            </small>
          </div>
        </div>
      )
    }
    const count = group.filter(checked).length
    const first = group[0]
    return (
      <div key={key} className="correctionGroup">
        <label>
          {group.length > 1 && record && (
            <input
              type="checkbox"
              disabled={locked}
              ref={(node) => {
                if (node) node.indeterminate = count > 0 && count < group.length
              }}
              checked={count === group.length}
              onChange={(e) =>
                decide(
                  group.map(occurrence),
                  e.target.checked ? "accepted" : "rejected",
                )
              }
            />
          )}
          <b>
            {first.before} → {first.after}
          </b>
          {group.length > 1 && <small>×{group.length}</small>}
        </label>
        {status === "accepted" && count > 0 && first.source !== "repeat" && (
          <RememberSpelling before={first.before} after={first.after} />
        )}
      </div>
    )
  }
  return (
    <section className="proposal correctionReview">
      <strong>
        {t("Transcript corrections", "转写更正")} · {edits.length}
      </strong>
      {edits.length > 100 ? (
        <ReviewList rows={rows} render={render} />
      ) : (
        <div className="correctionGroups">{rows.map(render)}</div>
      )}
      <footer>
        {status ? (
          <small>
            {status === "accepted"
              ? t("Applied", "已应用") + " · " + selected.length
              : t("Discarded", "已放弃")}
          </small>
        ) : !record || stale ? (
          <small>
            {t(
              "Preview only. Ask again to edit.",
              "仅供预览。请重新提问以更改转写。",
            )}
          </small>
        ) : (
          <>
            {!stopReview && (!discard || edits.length > 1) && (
              <button
                disabled={pending}
                onClick={() => decide("batch", "rejected")}
              >
                {discard ? t("Discard all", "全部放弃") : t("Discard", "放弃")}
              </button>
            )}
            <button
              className="primary"
              disabled={pending || assistant.correcting || !selected.length}
              onClick={() => void apply()}
            >
              {stopReview
                ? t("Stop and apply selected", "停止并应用所选更正")
                : t("Apply selected", "应用所选更正")}{" "}
              ({selected.length})
            </button>
          </>
        )}
      </footer>
    </section>
  )
}
