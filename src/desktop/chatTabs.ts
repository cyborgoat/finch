// An empty ID is an unsaved conversation. Never persist drafts or message text.
export type TabState = { ids: string[]; active: string }

function key(recording: string) {
  return "finch.chat.tabs.v1." + recording
}

export function restoreTabs(
  recording: string,
  threads: { id: string }[],
): TabState {
  const first = threads[0]?.id ?? ""
  try {
    const saved = JSON.parse(localStorage.getItem(key(recording)) || "null")
    if (Array.isArray(saved?.ids)) {
      const valid = new Set(threads.map((item) => item.id))
      const ids = [...new Set<string>(saved.ids)].filter((id) => valid.has(id))
      if (ids.length)
        return {
          ids,
          active: ids.includes(saved.active) ? saved.active : ids[0],
        }
      if (!saved.ids.length) return { ids: [""], active: "" }
    }
  } catch {
    // Storage may be unavailable or from an older webview.
  }
  return { ids: [first], active: first }
}

export function saveTabs(recording: string, tabs?: TabState) {
  try {
    if (!tabs) return localStorage.removeItem(key(recording))
    const ids = tabs.ids.filter(Boolean)
    localStorage.setItem(
      key(recording),
      JSON.stringify({ ids, active: tabs.active || ids[0] }),
    )
  } catch {
    // Tab navigation still works in memory.
  }
}

export function withoutTab(tabs: TabState, id: string): TabState {
  const index = tabs.ids.indexOf(id)
  if (index < 0) return tabs
  const ids = tabs.ids.filter((item) => item !== id)
  return {
    ids: ids.length ? ids : [""],
    active: tabs.active === id ? (ids[index] ?? ids.at(-1) ?? "") : tabs.active,
  }
}
