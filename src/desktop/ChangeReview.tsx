import { useState, type ReactNode } from "react"
import { Check, X } from "lucide-react"
import { MarkdownContent } from "@/components/documents/MarkdownContent"
import type { Review } from "./chatSession"
import type { Assistant } from "./Assistant"
import type { Proposal } from "./proposals"
import { clock, report, useText } from "./api"

export function ChangeReview({
  changes,
  review,
  assistant,
  model,
  decide,
  citation,
  resolve,
}: {
  changes: Proposal[]
  review?: Review
  assistant: Assistant
  model: string
  decide: (target: string, status: "accepted" | "rejected") => void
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
      if (await assistant.apply(source, { ...c, body: resolve(c.body) }, model))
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
        const row = Number(c.target.slice(1)) - 1
        const segment = source?.record.transcript.segments[row]
        const before =
          c.target === "note"
            ? source?.selection || source?.note?.body
            : source?.record.side_notes.find((n) => n.row === row)?.body
        const label =
          c.target === "new"
            ? t("New note", "新建笔记")
            : c.target === "note"
              ? source?.selection
                ? t("Edit selection", "编辑选区")
                : t("Edit note", "编辑笔记")
              : t("Side note", "旁注")
        const status = review?.decisions[c.target]
        return (
          <section className="proposal" key={c.target}>
            <strong>
              {label} ·{" "}
              {segment
                ? clock(segment.start)
                : c.title || source?.note?.title || c.target}
            </strong>
            {before && (
              <details open>
                <summary>{t("Before", "原文")}</summary>
                <div className="changeBefore">{before}</div>
              </details>
            )}
            <div className="changeAfter">
              <MarkdownContent citation={citation}>{c.body}</MarkdownContent>
            </div>
            {source && (
              <footer>
                {status ? (
                  <small>
                    {status === "accepted"
                      ? t("Accepted", "已接受")
                      : t("Rejected", "已拒绝")}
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
                      disabled={pending}
                      className="primary"
                      onClick={() => void accept(c)}
                    >
                      <Check />
                      {segment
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
