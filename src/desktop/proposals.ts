import type { ChatScope, Note, RecordingData } from "./api"

export type Intent = {
  prompt?: string
  row?: number
  segment?: RecordingData["transcript"]["segments"][number]
  note?: Note
  selection?: string
  recap?: boolean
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

export function focusFor({ record, row, note, selection }: Origin) {
  if (row !== undefined) return { row: "T" + (row + 1) }
  if (!note) return
  if (selection) return { selection }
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
        !/^(new|note|T[1-9]\d*)$/.test(c.target) ||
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
  const { record, row, note, recap, scope } = origin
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

export function sameNote(a?: Note, b?: Note) {
  return !!a && !!b && a.id === b.id && a.body === b.body && a.title === b.title
}

export function replaceSelection(
  body: string,
  selection: string,
  replacement: string,
) {
  const position = body.indexOf(selection)
  if (!selection || position < 0 || position !== body.lastIndexOf(selection))
    return
  return (
    body.slice(0, position) +
    replacement +
    body.slice(position + selection.length)
  )
}
