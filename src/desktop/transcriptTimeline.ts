import type { Segment } from "./api"

// Saved turns carry only the label. Recognize Finch's default labels and
// common provider IDs, including the part prefix on multi-request recordings.
const automaticLabel =
  /^(?:\d+\s*·\s*)?(?:(?:speaker|spk|说话人)[ _-]*)?(?:\d+|[a-z])$/i

export function speakerGroups(segments: Segment[]) {
  const groups = new Map<
    string,
    { color: number; seconds: number; named: boolean }
  >()
  for (const { speaker, start, end } of segments) {
    if (!speaker) continue
    const person = groups.get(speaker) ?? {
      color: groups.size % 6,
      seconds: 0,
      named: !automaticLabel.test(speaker.trim()),
    }
    person.seconds += Math.max(0, end - start)
    groups.set(speaker, person)
  }
  // Preserve first-appearance colors and use first appearance to break ties.
  return new Map(
    [...groups].sort(
      ([, a], [, b]) =>
        Number(b.named) - Number(a.named) || b.seconds - a.seconds,
    ),
  )
}

// During silence, reveal the closest turn without marking it as playing.
export function nearestTurn(segments: Segment[], at: number) {
  let best = -1
  let distance = Infinity
  for (const [i, s] of segments.entries()) {
    if (s.start <= at && at < s.end) return i
    const gap = Math.max(s.start - at, at - s.end)
    if (gap < distance) {
      distance = gap
      best = i
    }
  }
  return best
}

// Keep note names and email addresses out of timestamp matching. A trailing
// @ also opens the picker, but only a colon commits to a time reference.
export function timestampToken(text: string) {
  const match = /(?:^|[^a-zA-Z0-9._+-])(@\d+[:：][\d:：]*)/u.exec(text)
  if (!match) return
  const start = match.index + match[0].length - match[1].length
  let value = match[1].slice(1).replaceAll("：", ":")
  if (/^\d{1,2}:\d{2}:$/.test(value) && start + match[1].length < text.length)
    value = value.slice(0, -1)
  return { start, end: start + value.length + 1, value }
}

export function timestampLookup(
  text: string,
  segments: Segment[],
  duration: number,
  playback: number,
) {
  const token = timestampToken(text)
  const prefix = !token && /(?:^|[^a-zA-Z0-9._+-])@(\d{0,2})$/u.exec(text)
  if (!token && !prefix) return
  const bounds = token ?? {
    start: text.lastIndexOf("@"),
    end: text.length,
    value: prefix ? prefix[1] : "",
  }
  const { end, value } = bounds
  const invalid = (error: "multiple" | "format" | "range" | "missing") => ({
    ...bounds,
    rows: [] as number[],
    resolved: undefined,
    error,
  })
  if (token && timestampToken(text.slice(end))) return invalid("multiple")
  const complete = /^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(value)
  if (token && !complete) return invalid("format")
  const [seconds, minutes, hours] = value.split(":").reverse().map(Number)
  if (complete && (seconds >= 60 || (hours !== undefined && minutes >= 60)))
    return invalid("format")
  const at = complete ? (hours ?? 0) * 3600 + minutes * 60 + seconds : playback
  if (complete && at >= duration) return invalid("range")
  const labels: number[] = []
  const hits: number[] = []
  const nearby: number[] = []
  const distance = (i: number) =>
    Math.max(segments[i].start - at, at - segments[i].end, 0)
  segments.forEach((s, i) => {
    if (!s.text.trim()) return
    if (complete && Math.floor(s.start) === at) labels.push(i)
    else if (s.start <= at && at < s.end) hits.push(i)
    else {
      const position = nearby.findIndex(
        (other) => distance(i) < distance(other),
      )
      if (position >= 0) nearby.splice(position, 0, i)
      else if (nearby.length < 4) nearby.push(i)
      if (nearby.length > 4) nearby.pop()
    }
  })
  const rows = [...labels, ...hits, ...nearby]
  if (!rows.length) return invalid("missing")
  // The displayed second identifies a fractional start even if the previous
  // turn was still playing at the start of that second.
  let resolved: number | undefined
  if (
    complete &&
    labels.length === 1 &&
    !hits.some((i) => segments[i].end > segments[labels[0]].start)
  )
    resolved = labels[0]
  else if (complete && !labels.length && hits.length === 1) resolved = hits[0]
  return { ...bounds, rows, resolved, error: undefined }
}
export type TimestampLookup = NonNullable<ReturnType<typeof timestampLookup>>
