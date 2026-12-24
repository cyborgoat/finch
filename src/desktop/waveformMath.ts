export function timeEntry(text: string, duration: number) {
  const value = text.trim().replaceAll("：", ":")
  if (!/^(?:\d{1,2}:)?\d{1,3}:\d{2}(?:\.\d{1,3})?$/.test(value)) return
  const [s, m, h] = value.split(":").reverse().map(Number)
  const seconds = (h ?? 0) * 3600 + m * 60 + s
  if (s >= 60 || (h !== undefined && m >= 60) || seconds > duration) return
  return seconds
}

export function windowStart(start: number, span: number, duration: number) {
  return Math.max(0, Math.min(start, duration - span))
}

export function waveformBars(
  peaks: number[],
  from: number,
  to: number,
  count: number,
) {
  const start = from * peaks.length
  const step = ((to - from) * peaks.length) / count
  return Array.from({ length: count }, (_, i) => {
    const lo = Math.floor(start + i * step)
    const hi = Math.min(
      peaks.length,
      Math.max(lo + 1, Math.floor(start + (i + 1) * step)),
    )
    let value = 0
    for (let j = lo; j < hi; j++) value = Math.max(value, peaks[j])
    return value
  })
}
