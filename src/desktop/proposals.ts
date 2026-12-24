import type { CorrectionTarget, ChatScope, Note, RecordingData } from "./api"

export type Intent = {
  prompt?: string
  row?: number
  timestamp?: CorrectionTarget
  segment?: RecordingData["transcript"]["segments"][number]
  note?: Note
  recap?: boolean
  selection?: string
  proofread?: boolean
  fullReview?: boolean
  newNote?: boolean
}

export type Origin = Intent & {
  record: RecordingData
  scope: ChatScope
  explicitFocus?: boolean
}
export type Proposal = {
  target: string
  body: string
  title?: string
}

export function focusFor({ record, row, note }: Origin) {
  if (row !== undefined) return { row: "T" + (row + 1) }
  if (!note) return
  const index = record.notes.findIndex(
    (n) => n.id === note.id && n.body === note.body && n.title === note.title,
  )
  if (index >= 0 && note.body.trim()) return { note: "N" + (index + 1) }
  return { draft: note.body }
}

// Only complete, single JSON documents may offer changes. Never interpret text
// embedded in ordinary answers, or accept multiple writes to the same target.
export function proposals(text: string): Proposal[] | undefined {
  try {
    const doc = JSON.parse(
      text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1"),
    )
    if (
      !doc ||
      Object.keys(doc).length !== 1 ||
      !Array.isArray(doc.changes) ||
      !doc.changes.length
    )
      return
    const seen = new Set<string>()
    for (const c of doc.changes) {
      if (
        !c ||
        typeof c.target !== "string" ||
        !/^(new|note|transcript|T[1-9]\d*)$/.test(c.target) ||
        seen.has(c.target) ||
        typeof c.body !== "string" ||
        !c.body.trim() ||
        (c.title !== undefined &&
          (c.target !== "new" || typeof c.title !== "string")) ||
        Object.keys(c).some((k) => !["target", "body", "title"].includes(k))
      )
        return
      seen.add(c.target)
    }
    return doc.changes
  } catch {
    return
  }
}

export function validTargets(changes: Proposal[], origin: Origin) {
  if (origin.proofread) return false
  const { record, row, note, recap, scope } = origin
  if (origin.timestamp || changes.some((c) => c.target === "transcript")) {
    const change = changes[0]
    return (
      !!origin.timestamp &&
      row !== undefined &&
      origin.timestamp.row === row &&
      scope === "focus" &&
      !note &&
      !recap &&
      changes.length === 1 &&
      change.target === "transcript" &&
      !!record.transcript.segments[row]?.text.trim() &&
      change.body !== record.transcript.segments[row].text &&
      !/\[\[[TNS]\d+\]\]|```/.test(change.body)
    )
  }
  const hasRow = (i: number) =>
    scope !== "notes" && (scope !== "focus" || row === i)
  return changes.every((c) => {
    if (recap && (c.target !== "new" || !/\[\[[ST]\d+\]\]/.test(c.body)))
      return false
    for (const match of c.body.matchAll(/\[\[([TNS])(\d+)\]\]/g)) {
      const i = Number(match[2]) - 1
      if (match[1] === "T" && !hasRow(i)) return false
      if (match[1] !== "T" && scope === "transcript") return false
      if (
        scope === "focus" &&
        match[1] === "N" &&
        focusFor(origin)?.note !== "N" + match[2]
      )
        return false
      if (
        scope === "focus" &&
        match[1] === "S" &&
        record.side_notes[i]?.row !== row
      )
        return false
      if (
        match[1] === "T"
          ? !(
              record.transcript.segments[i] ||
              (i === -1 && record.transcript.text)
            )
          : match[1] === "N"
            ? !record.notes[i]
            : !record.side_notes[i]
      )
        return false
    }
    if (c.target === "note")
      return !!note && scope !== "transcript" && scope !== "notes"
    if (c.target === "new") return true
    const i = Number(c.target.slice(1)) - 1
    return (
      hasRow(i) &&
      !!record.transcript.segments[i] &&
      (row === undefined || row === i)
    )
  })
}

const sources = [
  "exact",
  "format",
  "vocabulary",
  "spelling",
  "sound",
  "dictionary",
  "consistency",
  "repeat",
  "ai",
] as const
export type Correction = {
  source?: (typeof sources)[number]
  id: number
  start: number
  before: string
  after: string
  certain: boolean
}

export function correctionBatch(text: string): Correction[] | undefined {
  if (!text.startsWith('{"corrections":')) return
  try {
    const doc = JSON.parse(text)
    const edits = doc.corrections
    if (Object.keys(doc).length !== 1 || !Array.isArray(edits) || !edits.length)
      return
    let last = -1,
      end = 0
    for (const e of edits) {
      if (
        !e ||
        Object.keys(e).length !== (e.source === undefined ? 5 : 6) ||
        (e.source !== undefined && !sources.includes(e.source)) ||
        !Number.isSafeInteger(e.id) ||
        e.id < 0 ||
        e.id < last ||
        !Number.isSafeInteger(e.start) ||
        e.start < 0 ||
        (e.id === last && e.start < end) ||
        typeof e.before !== "string" ||
        !e.before.trim() ||
        typeof e.after !== "string" ||
        !e.after.trim() ||
        e.after === e.before ||
        typeof e.certain !== "boolean"
      )
        return
      last = e.id
      end = e.start + e.before.length
    }
    return edits
  } catch {
    return
  }
}

export function originalText(record: RecordingData, id: number) {
  const { segments, text } = record.transcript
  return id === 0 && !segments.length ? text : segments[id - 1]?.text
}

// The scanner sorts by original position. Build one replacement per segment
// without shifting the anchors of later selected occurrences.
export function correctionBodies(record: RecordingData, edits: Correction[]) {
  const changes: { row?: number; body: string }[] = []
  let cursor = 0,
    id = -1,
    original = ""
  for (const e of edits) {
    if (id !== e.id) {
      if (changes.length)
        changes[changes.length - 1].body += original.slice(cursor)
      if (e.id < id) return
      id = e.id
      cursor = 0
      original = originalText(record, id) ?? ""
      changes.push({ row: id ? id - 1 : undefined, body: "" })
    }
    if (e.start < cursor || !original.startsWith(e.before, e.start)) return
    changes[changes.length - 1].body +=
      original.slice(cursor, e.start) + e.after
    cursor = e.start + e.before.length
  }
  if (!changes.length) return
  changes[changes.length - 1].body += original.slice(cursor)
  return changes
}

export function sameNote(a?: Note, b?: Note) {
  return !!a && !!b && a.id === b.id && a.body === b.body && a.title === b.title
}
