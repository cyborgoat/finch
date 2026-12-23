"use client"

import { useState } from "react"
import { BookCheck, BookPlus, Check, RotateCcw, SpellCheck } from "lucide-react"

const lines = [
  ["00:14", "We’re launching ", " on Monday."],
  ["00:28", "Show the office on the ", "."],
  ["00:42", "June will demo ", " for the team."],
] as const
const initial = [true, false, true]

export function CorrectionDemo() {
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
      aria-label="Try a correction on a sample transcript"
    >
      <div className="review">
        <div className="review-head">
          <SpellCheck size={18} aria-hidden />
          Transcript corrections
          <span>Interactive example</span>
        </div>
        <p className="question">The product is called MAAP.</p>
        <div className="matches">
          {lines.map(([time, before, after], i) => (
            <label key={time}>
              {applied ? (
                <span className="check">
                  {selection[i] && <Check size={16} aria-label="Changed" />}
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
                    {!applied && <del>map</del>} <ins>MAAP</ins>
                  </>
                ) : (
                  "map"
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
              {saved ? "Remembered in demo" : "Remember this spelling"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                select(initial)
                remember(false)
              }}
            >
              Reset
            </button>
          )}
          <span className="sr-only" role="status">
            {applied
              ? count === 1
                ? "One change applied to the example."
                : count + " changes applied to the example."
              : count + " selected."}
          </span>
          {applied ? (
            <button type="button" onClick={() => apply(false)}>
              <RotateCcw size={14} /> Undo
            </button>
          ) : (
            <button type="button" disabled={!count} onClick={() => apply(true)}>
              Apply selected · {count}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
