"use client"

import { useState } from "react"
import { BookCheck, BookPlus, Check, RotateCcw, SpellCheck } from "lucide-react"

import { translate, type Localized } from "@/lib/i18n"

const initial = [true, false, true]

export function CorrectionDemo({ locale }: Localized) {
  const t = translate(locale)
  const original = t("map", "星图")
  const replacement = t("MAAP", "星途")
  const lines = t(
    [
      ["00:14", "We’re launching ", " on Monday."],
      ["00:28", "Show the office on the ", "."],
      ["00:42", "June will demo ", " for the team."],
    ],
    [
      ["00:14", "我们周一发布「", "」。"],
      ["00:28", "在", "上标出北极星。"],
      ["00:42", "小林会给大家演示「", "」。"],
    ],
  )
  const [selection, select] = useState(initial)
  const [applied, apply] = useState(false)
  const [saved, remember] = useState(false)
  const count = selection.filter(Boolean).length
  function toggle(index: number) {
    select(selection.map((on, i) => (i === index ? !on : on)))
  }
  return (
    <div
      className="review-stage"
      role="group"
      aria-label={t(
        "Try a correction on a sample transcript",
        "试着更正这段转写",
      )}
    >
      <div className="review">
        <div className="review-head">
          <SpellCheck size={18} aria-hidden />
          {t("Transcript corrections", "转写纠错")}
          <span>{t("Interactive example", "互动示例")}</span>
        </div>
        <p className="question">
          {t("The product is called MAAP.", "产品名是「星途」。")}
        </p>
        <div className="matches">
          {lines.map(([time, before, after], i) => (
            <label key={time}>
              {applied ? (
                <span className="check">
                  {selection[i] && (
                    <Check size={16} aria-label={t("Changed", "已更正")} />
                  )}
                </span>
              ) : (
                <input
                  type="checkbox"
                  checked={selection[i]}
                  onChange={() => toggle(i)}
                />
              )}
              <span className="time">{time}</span>
              <span>
                {before}
                {selection[i] ? (
                  <>
                    {!applied && <del>{original}</del>} <ins>{replacement}</ins>
                  </>
                ) : (
                  original
                )}
                {after}
              </span>
            </label>
          ))}
        </div>
        <div className="review-actions">
          {applied ? (
            <button
              type="button"
              aria-pressed={saved}
              onClick={() => remember(!saved)}
            >
              {saved ? <BookCheck size={16} /> : <BookPlus size={16} />}
              {saved
                ? t("Remembered in demo", "已在示例中记住")
                : t("Remember this spelling", "记住此拼写")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                select(initial)
                remember(false)
              }}
            >
              {t("Reset", "重置")}
            </button>
          )}
          <span className="sr-only" role="status">
            {applied
              ? t(
                  count === 1
                    ? "One change applied to the example."
                    : count + " changes applied to the example.",
                  "已更正示例中的 " + count + " 处。",
                )
              : t(count + " selected.", "已选择 " + count + " 处。")}
          </span>
          {applied ? (
            <button type="button" onClick={() => apply(false)}>
              <RotateCcw size={14} /> {t("Undo", "撤销")}
            </button>
          ) : (
            <button type="button" disabled={!count} onClick={() => apply(true)}>
              {t("Apply selected", "应用所选更正")} · {count}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
