const storageKey = "finch.notes.zoom"
const zoomSteps = new Map([
  ["+", 1],
  ["=", 1],
  ["-", -1],
  ["0", 0],
])

// A callback ref keeps wheel events local to the note and updates the type
// scale without rerendering the editor or disturbing the selection.
export function bindNoteZoom(surface: HTMLElement | null) {
  if (!surface) return
  const note = surface
  const scroll = note.closest<HTMLElement>(".noteScroll") ?? note
  let zoom = 100
  try {
    const saved = Number(localStorage.getItem(storageKey))
    if (saved >= 80 && saved <= 180 && saved % 10 === 0) zoom = saved
  } catch {
    // Storage may be unavailable in a restricted webview.
  }
  note.style.setProperty("--note-zoom", String(zoom / 100))

  function adjust(step: number) {
    const next = step ? Math.max(80, Math.min(180, zoom + step * 10)) : 100
    if (next === zoom) return
    zoom = next
    note.style.setProperty("--note-zoom", String(zoom / 100))
    try {
      localStorage.setItem(storageKey, String(zoom))
    } catch {
      // The current note still reflects the new size.
    }
  }

  function shortcut(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return
    const step = zoomSteps.get(e.key)
    if (
      step === undefined ||
      e.defaultPrevented ||
      !note.getClientRects().length ||
      document.querySelector("dialog[open]") ||
      (e.target instanceof Element &&
        e.target !== document.body &&
        !note.closest(".notes")?.contains(e.target))
    )
      return
    e.preventDefault()
    e.stopPropagation()
    adjust(step)
  }

  let distance = 0
  let lastWheel = 0
  function wheel(e: WheelEvent) {
    if (!(e.metaKey || e.ctrlKey) || !e.deltaY || e.altKey) return
    e.preventDefault()
    // Accumulate small trackpad movements instead of stepping on every pixel.
    if (e.timeStamp - lastWheel > 200 || distance * e.deltaY < 0) distance = 0
    lastWheel = e.timeStamp
    distance += e.deltaMode === 0 ? e.deltaY : Math.sign(e.deltaY) * 40
    if (Math.abs(distance) < 40) return
    adjust(-Math.sign(distance))
    distance = 0
  }

  window.addEventListener("keydown", shortcut, true)
  scroll.addEventListener("wheel", wheel, { passive: false, capture: true })
  return () => {
    window.removeEventListener("keydown", shortcut, true)
    scroll.removeEventListener("wheel", wheel, true)
  }
}
