import { useState } from "react"
import { RememberSpelling } from "./Vocabulary"
import type { Review } from "./chatSession"
import type { Assistant } from "./Assistant"
import { clock, report, useText } from "./api"
import { correctionBodies, originalText, type Correction } from "./proposals"

function occurrence(e: Correction) {
  return e.id + ":" + e.start
}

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

export function CorrectionReview({
  edits,
  review,
  stale,
  assistant,
  seek,
  decide,
}: {
  edits: Correction[]
  review?: Review
  stale: boolean
  assistant: Assistant
  seek: (seconds: number) => void
  decide: (keys: string | string[], status: "accepted" | "rejected") => void
}) {
  const t = useText()
  const [pending, setPending] = useState(false)
  const record = review?.origin.record
  const status = review?.decisions.batch
  const locked = pending || stale || !!status || !record
  const groups = new Map<string, Correction[]>()
  for (const e of edits) {
    const key = JSON.stringify([e.before, e.after])
    const group = groups.get(key) ?? []
    group.push(e)
    groups.set(key, group)
  }
  function checked(e: Correction) {
    const decision = review?.decisions[occurrence(e)]
    return decision ? decision === "accepted" : e.certain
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
    try {
      if (await assistant.applyCorrections(record, bodies))
        decide("batch", "accepted")
    } catch (e) {
      report(e)
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="proposal correctionReview">
      <strong>
        {t("Transcript corrections", "转写更正")} · {edits.length}
      </strong>
      <div className="correctionGroups">
        {Array.from(groups, ([key, group]) => {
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
                      if (node)
                        node.indeterminate = count > 0 && count < group.length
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
              {status === "accepted" && count > 0 && (
                <RememberSpelling before={first.before} after={first.after} />
              )}
              {record &&
                group.map((e) => {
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
                            title={segment.speaker ?? undefined}
                            onClick={() => {
                              seek(segment.start)
                              assistant.reveal(e.id - 1)
                            }}
                          >
                            {clock(segment.start)}
                          </button>
                        )}
                        {excerpt(originalText(record, e.id) ?? "", e)}
                        {!e.certain && (
                          <small>{t("Check in context", "请核对上下文")}</small>
                        )}
                      </div>
                    </div>
                  )
                })}
            </div>
          )
        })}
      </div>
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
            <button
              disabled={pending}
              onClick={() => decide("batch", "rejected")}
            >
              {t("Discard", "放弃")}
            </button>
            <button
              className="primary"
              disabled={pending || assistant.correcting || !selected.length}
              onClick={() => void apply()}
            >
              {t("Apply selected", "应用所选更正")} ({selected.length})
            </button>
          </>
        )}
      </footer>
    </section>
  )
}
