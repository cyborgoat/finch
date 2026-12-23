"use client"

import { useState, useSyncExternalStore } from "react"
import { desktop } from "./downloads"

const commands = [
  ["Record", "N"],
  ["Import audio", "O"],
  ["Find in a transcript or note", "F"],
  ["Search the library", "Shift", "F"],
  ["Show or hide Chat", "J"],
  ["Add a side note", "Shift", "M"],
  ["Save a correction", "Enter"],
  ["Switch between Edit and View", "Shift", "E"],
]
const subscribe = () => () => {}

export function Shortcuts() {
  const detected = useSyncExternalStore(subscribe, desktop, () => undefined)
  const [choice, setChoice] = useState<string>()
  const current = choice ?? detected ?? "macOS"
  const mac = current === "macOS"
  return (
    <>
      <div className="shortcuts-header">
        <h2 id="keys-title">Keyboard shortcuts</h2>
        <div
          role="group"
          aria-label="Shortcut platform"
          className="platform-toggle"
        >
          {["macOS", "Windows"].map((platform) => (
            <button
              key={platform}
              className="platform-toggle-button"
              type="button"
              aria-pressed={current === platform}
              onClick={() => setChoice(platform)}
            >
              {platform}
            </button>
          ))}
        </div>
      </div>
      <dl className="shortcuts-grid">
        {commands.map(([name, ...keys]) => (
          <div className="shortcut-row" key={name}>
            <dt className="shortcut-action">{name}</dt>
            <dd className="shortcut-keys">
              <kbd className="kbd-key" aria-label={mac ? "Command" : "Control"}>
                {mac ? "⌘" : "Ctrl"}
              </kbd>
              {keys.map((k) => (
                <kbd className="kbd-key" key={k}>
                  {k}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </>
  )
}
