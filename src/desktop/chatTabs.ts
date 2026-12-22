import type { ChatScope, Mention } from "./api"
import type { Intent } from "./proposals"

export type Draft = {
  text?: string
  mentions?: Mention[]
  intent?: Intent
  scope?: ChatScope
}

// Only a first send creates a SQLite thread. Draft IDs are local to this session.
export function newTab() {
  return "draft:" + crypto.randomUUID()
}

export function unsaved(id: string) {
  return id.startsWith("draft:")
}

export type TabState = { ids: string[]; active: string }

function key(recording: string) {
  return "finch.chat.tabs.v1." + recording
}

export function restoreTabs(
  recording: string,
  threads: { id: string }[],
): TabState {
  const first = threads[0]?.id ?? newTab()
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
      if (!saved.ids.length) return singleTab()
    }
  } catch {
    // Storage may be unavailable or from an older webview.
  }
  return { ids: [first], active: first }
}

export function saveTabs(recording: string, tabs?: TabState) {
  try {
    if (!tabs) return localStorage.removeItem(key(recording))
    const ids = tabs.ids.filter((id) => !unsaved(id))
    localStorage.setItem(
      key(recording),
      JSON.stringify({
        ids,
        active: unsaved(tabs.active) ? ids[0] : tabs.active,
      }),
    )
  } catch {
    // Tab navigation still works in memory.
  }
}

function singleTab(): TabState {
  const active = newTab()
  return { ids: [active], active }
}

export function commitTab(
  tabs: TabState,
  draft: string,
  target: string,
): TabState {
  if (draft === target) return tabs
  return {
    ids: tabs.ids.map((id) => (id === draft ? target : id)),
    active: tabs.active === draft ? target : tabs.active,
  }
}

export function withoutTab(tabs: TabState, id: string): TabState {
  const index = tabs.ids.indexOf(id)
  if (index < 0) return tabs
  const ids = tabs.ids.filter((item) => item !== id)
  if (!ids.length) return singleTab()
  return {
    ids,
    active:
      tabs.active === id ? (ids[index] ?? ids[ids.length - 1]) : tabs.active,
  }
}
