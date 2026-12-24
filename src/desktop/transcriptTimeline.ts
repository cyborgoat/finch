import type { Segment } from "./api"

// Recognize Finch's default labels and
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

// Use the original label for older recordings. A manual exception has an
// explicitly empty ID. Mixed turns can be expanded to choose a single voice.
export function detectedSpeaker(
  segments: Segment[],
  first: number,
  last: number,
) {
  const label = segments[first]?.speaker
  const source = segments[first]?.speaker_id ?? label
  if (!label || !source) return
  for (let i = first; i <= last; i++) {
    const s = segments[i]
    if ((s.speaker_id ?? s.speaker) !== source || s.speaker !== label) return
  }
  let count = 0,
    start = 0,
    end = 0,
    wholeName = true
  for (const s of segments) {
    if (s.speaker !== label) continue
    if ((s.speaker_id ?? s.speaker) !== source) {
      wholeName = false
      continue
    }
    if (!count) start = s.start
    count++
    end = s.end
  }
  return { source, count, start, end, wholeName }
}

export type Turn = { first: number; last: number; end: number }

export function displayTurns(
  segments: Segment[],
  visible: (i: number) => boolean = () => true,
) {
  const turns: Turn[] = []
  segments.forEach((s, i) => {
    if (!visible(i)) return
    const previous = turns.at(-1)
    if (
      previous &&
      previous.last === i - 1 &&
      s.speaker?.trim() &&
      segments[previous.first].speaker === s.speaker
    ) {
      previous.last = i
      previous.end = Math.max(previous.end, s.end)
    } else turns.push({ first: i, last: i, end: s.end })
  })
  return turns
}

// Keep display punctuation outside text anchors so offsets still address source rows.
export function segmentSeparator(a: Segment, b: Segment) {
  if (b.start - a.end >= 5) return "\n\n"
  if (
    !a.text ||
    !b.text ||
    /[\s([{“‘《（【]$/u.test(a.text) ||
    /^[\s.,?!:;…。，！？；：)\]}”’》）】、]/u.test(b.text)
  )
    return ""
  if (
    /[\p{Script=Han}，。！？、；：]$/u.test(a.text) &&
    /^\p{Script=Han}/u.test(b.text)
  )
    return ""
  return " "
}

type Timeline = { furthest: number[]; ordered: boolean }
const timelines = new WeakMap<Segment[], Timeline>()
function locate(segments: Segment[], at: number, nearest: boolean) {
  let index = timelines.get(segments)
  if (!index) {
    // Prefix maxima preserve first-match semantics even for nested overlaps.
    let last = 0,
      ordered = true
    const furthest = segments.map((s, i) => {
      if (i && segments[i - 1].start > s.start) ordered = false
      if (s.end > segments[last].end) last = i
      return last
    })
    index = { furthest, ordered }
    timelines.set(segments, index)
  }
  if (!index.ordered) {
    let best = -1,
      gap = Infinity
    for (const [i, s] of segments.entries()) {
      if (s.start <= at && at < s.end) return i
      const d = Math.max(s.start - at, at - s.end)
      if (nearest && d < gap) {
        best = i
        gap = d
      }
    }
    return best
  }
  let lo = 0,
    hi = segments.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (segments[index.furthest[mid]].end <= at) lo = mid + 1
    else hi = mid
  }
  if (segments[lo]?.start <= at) return lo
  if (!nearest || !segments.length) return -1
  if (!lo) return 0
  const prior = index.furthest[lo - 1]
  return !segments[lo] || at - segments[prior].end <= segments[lo].start - at
    ? prior
    : lo
}

export function activeSegment(segments: Segment[], at: number) {
  return locate(segments, at, false)
}
export function nearestTurn(segments: Segment[], at: number) {
  return locate(segments, at, true)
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
