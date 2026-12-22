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
