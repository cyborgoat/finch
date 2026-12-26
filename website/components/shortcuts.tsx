"use client"

import { useState, useSyncExternalStore } from "react"
import { desktop } from "./downloads"

import { translate, type Localized } from "@/lib/i18n"

const subscribe = () => () => {}

export function Shortcuts({ locale }: Localized) {
  const t = translate(locale)
  const commands = [
    [t("Record", "录音"), "N"],
    [t("Import audio", "导入音频"), "O"],
    [t("Find in a transcript or note", "在转写或笔记中查找"), "F"],
    [t("Search the library", "搜索录音库"), "Shift", "F"],
    [t("Show or hide Chat", "切换对话侧栏"), "J"],
    [t("Add a side note", "添加旁注"), "Shift", "M"],
    [t("Save a correction", "保存更正"), "Enter"],
    [t("Switch between Edit and View", "切换笔记编辑与阅读"), "Shift", "E"],
  ]
  const detected = useSyncExternalStore(subscribe, desktop, () => undefined)
  const [choice, setChoice] = useState<string>()
  const current = choice ?? detected ?? "macOS"
  const mac = current === "macOS"
  return (
    <>
      <div className="shortcuts-header">
        <h2 id="keys-title">{t("Keyboard shortcuts", "键盘快捷键")}</h2>
        <div
          role="group"
          aria-label={t("Shortcut platform", "快捷键适用平台")}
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
