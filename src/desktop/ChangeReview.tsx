import { useState, type ReactNode } from "react"
import { Check, X } from "lucide-react"
import { MarkdownContent } from "@/components/documents/MarkdownContent"
import { RememberSpelling } from "./Vocabulary"
import type { Review } from "./chatSession"
import type { Assistant } from "./Assistant"
import type { Proposal } from "./proposals"
import { clock, report, useText } from "./api"

// Highlight the smallest changed span on word boundaries in both languages.
export function difference(before: string, after: string) {
  const words = new Intl.Segmenter(undefined, { granularity: "word" })
  const parts = (s: string) =>
    Array.from(words.segment(s), (entry) => entry.segment)
  const a = parts(before),
    b = parts(after)
  let left = 0,
    right = 0
  while (left < a.length && a[left] === b[left]) left++
  while (
    right < Math.min(a.length, b.length) - left &&
    a.at(-1 - right) === b.at(-1 - right)
  )
    right++
  const span = (tokens: string[]) =>
    tokens.slice(left, tokens.length - right).join("")
  const from = span(a).trim(),
    to = span(b).trim()
  // Offer only a short term replacement, never an entire rewritten turn.
  const spelling =
    from !== to &&
    [from, to].every(
      (term) =>
        /[\p{L}\p{N}]/u.test(term) &&
        Array.from(term).length <= 100 &&
        term.split(/\s+/).length <= 8 &&
        !/[\r\n。！？!?]/.test(term),
    )
      ? { before: from, after: to }
      : undefined
  const highlighted = [a, b].map((tokens) => (
    <>
      {tokens.slice(0, left).join("")}
      <mark>{span(tokens)}</mark>
      {tokens.slice(tokens.length - right).join("")}
    </>
  ))
  return { highlighted, spelling }
}

export function ChangeReview({
  changes,
  stale,
  review,
  assistant,
  model,
  decide,
  citation,
  resolve,
}: {
  changes: Proposal[]
  stale: boolean
  review?: Review
  assistant: Assistant
  model: string
  decide: (target: string, status: "accepted" | "rejected" | "undone") => void
  citation: (code: string) => ReactNode
  resolve: (body: string) => string
}) {
  const t = useText()
  const [pending, setPending] = useState(false)
  const source = review?.origin
  async function accept(c: Proposal) {
    if (!source || pending) return
    setPending(true)
    try {
      if (
        await assistant.apply(
          source,
          c.target === "transcript" ? c : { ...c, body: resolve(c.body) },
          model,
          () => decide(c.target, "undone"),
        )
      )
        decide(c.target, "accepted")
    } catch (e) {
      report(e)
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="changeReview">
      {!source && (
        <small>
          {t(
            "Preview only. Ask again with the current sources to apply changes.",
            "仅供预览。请使用当前来源重新提问以应用更改。",
          )}
        </small>
      )}
      {changes.map((c) => {
        const correction = c.target === "transcript"
        const row = correction
          ? (source?.row ?? -1)
          : Number(c.target.slice(1)) - 1
        const segment = source?.record.transcript.segments[row]
        const before = correction
          ? segment?.text
          : c.target === "note"
            ? source?.note?.body
            : source?.record.side_notes.find((n) => n.row === row)?.body
        const diff =
          correction && before ? difference(before, c.body) : undefined
        const label = correction
          ? t("Transcript correction", "转写更正")
          : c.target === "new"
            ? t("New note", "新建笔记")
            : c.target === "note"
              ? t("Edit note", "编辑笔记")
              : t("Side note", "旁注")
        const status = review?.decisions[c.target]
        return (
          <section className="proposal" key={c.target}>
            <strong>
              {label}
              {segment
                ? " · " +
                  clock(segment.start) +
                  (correction ? " – " + clock(segment.end) : "") +
                  (segment.speaker ? " · " + segment.speaker : "")
                : correction
                  ? ""
                  : " · " + (c.title || source?.note?.title || c.target)}
            </strong>
            {before && (
              <details open>
                <summary>{t("Before", "原文")}</summary>
                <div className="changeBefore">
                  {diff?.highlighted[0] ?? before}
                </div>
              </details>
            )}
            <div className="changeAfter">
              {correction ? (
                <div className="correctedText">
                  <small>{t("After", "更正后")}</small>
                  {diff?.highlighted[1] ?? c.body}
                </div>
              ) : (
                <MarkdownContent citation={citation}>{c.body}</MarkdownContent>
              )}
            </div>
            {status === "accepted" && diff?.spelling && (
              <RememberSpelling {...diff.spelling} />
            )}
            {source && (
              <footer>
                {status ? (
                  <small>
                    {status === "accepted"
                      ? t("Accepted", "已接受")
                      : t("Rejected", "已拒绝")}
                  </small>
                ) : (correction && stale) || !assistant.canApply(source, c) ? (
                  <small>
                    {t(
                      "Sources changed. Ask again to edit.",
                      "来源已更改，请重新提问。",
                    )}
                  </small>
                ) : (
                  <>
                    <button
                      disabled={pending}
                      onClick={() => decide(c.target, "rejected")}
                    >
                      <X />
                      {t("Reject", "拒绝")}
                    </button>
                    <button
                      disabled={pending || (correction && assistant.correcting)}
                      title={
                        correction && assistant.correcting
                          ? t(
                              "Finish editing or processing the transcript first.",
                              "请先完成转写编辑或处理。",
                            )
                          : undefined
                      }
                      className="primary"
                      onClick={() => void accept(c)}
                    >
                      <Check />
                      {correction
                        ? t("Accept correction", "接受更正")
                        : segment
                          ? t("Save side note", "保存旁注")
                          : t("Accept", "接受")}
                    </button>
                  </>
                )}
              </footer>
            )}
          </section>
        )
      })}
    </div>
  )
}
