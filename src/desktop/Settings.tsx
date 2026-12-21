import { Connection, type ProfileEditor } from "./Profiles"
import { Templates } from "./Templates"
import { Voices } from "./Voices"
import { FolderSettings } from "./FolderSettings"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import { useState, useRef, useImperativeHandle, type Ref } from "react"
import {
  UsersRound,
  FolderOpen,
  Cpu,
  Palette,
  Keyboard,
  Search,
  Check,
  SlidersHorizontal,
  LayoutTemplate,
  NotebookPen,
} from "lucide-react"
import {
  call,
  client,
  mac,
  mod,
  type Appearance,
  type Settings,
  type Tab,
  useText,
} from "./api"
import { HelpTip, Modal, Picker } from "./controls"

export function Preferences({
  ref,
  prefs,
  initial,
  libraryBusy,
  preview,
  close,
}: {
  ref: Ref<ExitGuard>
  prefs: Settings
  preview: (value: Appearance) => void
  initial: Tab
  libraryBusy: boolean
  close: () => void
}) {
  const [templates, showTemplates] = useState(false)
  const profile = useRef<ProfileEditor>(null)
  const template = useRef<ExitGuard>(null)
  const [locked, lock] = useState(false)
  const [tab, setTab] = useState<Tab>(initial)
  const [draft, set] = useState(prefs)
  const [error, setError] = useState("")
  const t = useText()
  // Speaker switches, model profiles and templates save independently.
  const changed =
    draft.name !== prefs.name ||
    draft.language !== prefs.language ||
    draft.transcript_language !== prefs.transcript_language ||
    draft.output !== prefs.output ||
    draft.style !== prefs.style ||
    draft.format !== prefs.format ||
    draft.autosave !== prefs.autosave ||
    draft.appearance.theme !== prefs.appearance.theme ||
    draft.appearance.density !== prefs.appearance.density ||
    draft.appearance.reading_size !== prefs.appearance.reading_size
  async function save() {
    lock(true)
    setError("")
    try {
      await call("preferences", {
        prefs: {
          ...draft,
          diarization: prefs.diarization,
          match_voice: prefs.match_voice,
        },
      })
      await client.invalidateQueries({ queryKey: ["settings"] })
      return true
    } catch (e) {
      setError(String(e))
      return false
    } finally {
      lock(false)
    }
  }
  async function canLeave(next?: Tab) {
    if (locked || next === tab) return false
    if (template.current && !(await template.current.canLeave())) return false
    const editor = profile.current
    const leavingSettings = !next && changed
    if (editor?.dirty) {
      const question = leavingSettings
        ? editor.prompt +
          " " +
          t(
            "Your other settings changes will also be saved or discarded.",
            "其他设置更改也将一并保存或放弃。",
          )
        : editor.prompt
      return resolveUnsaved(t, question, async () => {
        if (!(await editor.save())) return false
        return !leavingSettings || save()
      })
    }
    return (
      !leavingSettings ||
      resolveUnsaved(
        t,
        t(
          "Save your changes before closing Settings?",
          "关闭设置前保存更改吗？",
        ),
        save,
      )
    )
  }
  useImperativeHandle(ref, () => ({ canLeave }))
  async function leave(next?: Tab) {
    if (!(await canLeave(next))) return
    if (next) setTab(next)
    else close()
  }
  const tabs = [
    ["general", t("General", "通用"), SlidersHorizontal],
    ["appearance", t("Appearance", "外观"), Palette],
    ["speech", t("Models", "模型"), Cpu],
    ["speakers", t("Speakers", "说话人"), UsersRound],
    ["notes", t("Notes", "笔记"), NotebookPen],
    ["storage", t("Storage", "存储"), FolderOpen],
    ["shortcuts", t("Shortcuts", "快捷键"), Keyboard],
  ] as const
  const section = tab === "llm" ? "speech" : tab
  const langs = [
    ["en", "English"],
    ["zh", "简体中文"],
  ] as const
  function select<
    K extends
      "language" | "transcript_language" | "output" | "style" | "format",
  >(k: K, label: string, options: readonly (readonly [Settings[K], string])[]) {
    return (
      <Picker
        label={label}
        showLabel
        value={draft[k]}
        options={options}
        onChange={(value) => set({ ...draft, [k]: value })}
      />
    )
  }
  return (
    <Modal title={t("Settings", "设置")} close={() => void leave()} wide>
      <div className="preferences">
        <nav>
          {tabs.map(([id, title, Symbol]) => (
            <button
              key={id}
              className={section === id ? "active" : ""}
              aria-current={section === id ? "page" : undefined}
              disabled={locked}
              onClick={() => {
                if (section !== id) void leave(id)
              }}
            >
              <Symbol />
              {title}
            </button>
          ))}
        </nav>
        <section key={tab}>
          {error && (
            <p role="alert" className="danger">
              {error}
            </p>
          )}
          {tab !== "speech" && tab !== "llm" && (
            <h2>{tabs.find(([k]) => k === tab)?.[1]}</h2>
          )}
          {tab === "shortcuts" ? (
            <Shortcuts />
          ) : tab === "storage" ? (
            <FolderSettings blocked={libraryBusy || changed} lock={lock} />
          ) : tab === "speakers" ? (
            <Voices prefs={prefs} lock={lock} />
          ) : tab === "speech" || tab === "llm" ? (
            <>
              <div
                className="modelTabs"
                role="group"
                aria-label={t("Models", "模型")}
              >
                {(["speech", "llm"] as const).map((category) => (
                  <button
                    key={category}
                    aria-pressed={category === tab}
                    disabled={locked}
                    onClick={() => void leave(category)}
                  >
                    {category === "speech"
                      ? t("Speech model (ASR)", "语音识别模型 (ASR)")
                      : t("Language model (LLM)", "大语言模型 (LLM)")}
                  </button>
                ))}
              </div>
              <Connection
                profiles={prefs[tab]}
                kind={tab}
                lock={lock}
                ref={profile}
              />
            </>
          ) : (
            <div className="stack settingRows">
              {tab === "appearance" ? (
                <AppearanceSettings
                  value={draft.appearance}
                  change={(appearance) => {
                    set({ ...draft, appearance })
                    preview(appearance)
                  }}
                />
              ) : tab === "general" ? (
                <>
                  <div className="nameField">
                    <div className="nameLabel">
                      <label htmlFor="yourName">
                        {t("Your name", "你的名字")}
                      </label>
                      <HelpTip
                        label={t(
                          "How Finch uses your name",
                          "Finch 如何使用你的名字",
                        )}
                      >
                        {t(
                          "With voice matching on, Finch labels your speech with this name. Leave it blank to use “Me”. Finch also sends your name to your language model when you generate a meeting summary.",
                          "开启声纹匹配后，Finch 会用这个名字标记你的发言。留空时显示“我”。生成会议摘要时，Finch 也会将你的名字发送给所选的语言模型。",
                        )}
                      </HelpTip>
                    </div>
                    <input
                      id="yourName"
                      value={draft.name}
                      onChange={(e) => set({ ...draft, name: e.target.value })}
                    />
                  </div>
                  {select(
                    "language",
                    t("Interface language", "界面语言"),
                    langs,
                  )}
                  {select(
                    "transcript_language",
                    t("Transcript language", "转写语言"),
                    [
                      ["auto", t("Auto-detect", "自动检测")],
                      ["en", "English"],
                      ["zh", "中文"],
                    ],
                  )}
                  <p>
                    {t(
                      "Choose the language spoken in the recording. This applies to future transcriptions.",
                      "选择录音中使用的语言。此设置将在下次转写时生效。",
                    )}
                  </p>
                  <p>
                    {t(
                      "Recordings, notes and chats are stored on this computer. API keys are kept in your system credential store.",
                      "录音、笔记和对话存储在本机，API 密钥保存在系统凭据库中。",
                    )}
                  </p>
                </>
              ) : (
                <>
                  <button onClick={() => showTemplates(true)}>
                    <LayoutTemplate />
                    {t("Manage note templates", "管理笔记模板")}
                  </button>
                  {templates && (
                    <Templates
                      ref={template}
                      prefs={prefs}
                      close={() => showTemplates(false)}
                    />
                  )}
                  {select("output", t("Note language", "笔记语言"), langs)}
                  {select("style", t("Summary style", "摘要风格"), [
                    ["concise", t("Concise", "简短")],
                    ["balanced", t("Balanced", "均衡")],
                    ["detailed", t("Detailed", "详细")],
                  ])}
                  {select("format", t("Summary format", "摘要格式"), [
                    ["bullets", t("Bullets", "项目列表")],
                    ["paragraphs", t("Paragraphs", "段落")],
                  ])}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.autosave}
                      onChange={(e) =>
                        set({ ...draft, autosave: e.target.checked })
                      }
                    />
                    {t("Automatically save notes", "自动保存笔记")}
                  </label>
                </>
              )}
              <footer>
                <button onClick={() => void leave()} disabled={locked}>
                  {t("Cancel", "取消")}
                </button>
                <button
                  disabled={locked}
                  className="primary"
                  onClick={async () => {
                    if (!changed || (await save())) close()
                  }}
                >
                  {t("Save", "保存")}
                </button>
              </footer>
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}

function AppearanceSettings({
  value,
  change,
}: {
  value: Appearance
  change: (value: Appearance) => void
}) {
  const t = useText()
  const themes = [
    ["system", t("System", "跟随系统")],
    ["light", t("Light", "浅色")],
    ["dark", t("Dark", "深色")],
  ] as const
  return (
    <>
      <div
        className="themeChoices"
        role="group"
        aria-label={t("Theme", "主题")}
      >
        {themes.map(([theme, label]) => (
          <button
            key={theme}
            data-theme={theme}
            aria-pressed={value.theme === theme}
            onClick={() => change({ ...value, theme })}
          >
            <span className="themeWindow" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <span>
              {label}
              {value.theme === theme && <Check aria-hidden />}
            </span>
          </button>
        ))}
      </div>
      <Picker
        showLabel
        label={t("Interface density", "界面密度")}
        value={value.density}
        options={[
          ["compact", t("Compact", "紧凑")],
          ["comfortable", t("Comfortable", "舒适")],
        ]}
        onChange={(density) => change({ ...value, density })}
      />
      <Picker
        showLabel
        label={t("Reading text size", "阅读字号")}
        value={value.reading_size}
        options={[
          ["small", t("Small", "小")],
          ["default", t("Default", "默认")],
          ["large", t("Large", "大")],
        ]}
        onChange={(reading_size) => change({ ...value, reading_size })}
      />
      <div className="readingSample">
        <small>{t("Transcript, notes and chat", "转写、笔记与对话")}</small>
        <p>
          {t(
            "Let’s review the new design on Thursday.",
            "我们周四一起看看新的设计。",
          )}
        </p>
      </div>
    </>
  )
}

function Shortcuts() {
  const t = useText()
  const [filter, search] = useState("")
  const actions = [
    [t("Record", "录音"), mod + "N"],
    [t("Import audio", "导入音频"), mod + "O"],
    [t("Search recordings", "搜索录音"), mod + "F"],
    [t("Settings", "设置"), mod + ","],
    [t("Save note", "保存笔记"), mod + "S"],
    [t("Play or pause", "播放或暂停"), t("Space", "空格")],
    [t("Skip back 15 seconds", "快退 15 秒"), "←"],
    [t("Skip forward 15 seconds", "快进 15 秒"), "→"],
    [t("Send chat message", "发送消息"), "Enter"],
    [t("New line in chat", "对话中换行"), "Shift + Enter"],
    [t("Switch focused chat tab", "切换聚焦的对话标签"), "← / →"],
    [
      t("Move focused chat tab", "移动聚焦的对话标签"),
      mac ? "⌥ ← / →" : "Alt + ← / →",
    ],
    [
      t("Close focused chat tab", "关闭聚焦的对话标签"),
      mac ? "Fn + ⌫" : "Delete",
    ],
  ].filter((row) =>
    row.join(" ").toLowerCase().includes(filter.toLowerCase().trim()),
  )
  const label = t("Search shortcuts", "搜索快捷键")
  return (
    <div className="shortcutList">
      <label className="search">
        <Search />
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {actions.map(([name, keys]) => (
        <div key={name}>
          {name}
          <kbd>{keys}</kbd>
        </div>
      ))}
      {!actions.length && (
        <p role="status">{t("No matching shortcuts", "没有匹配的快捷键")}</p>
      )}
    </div>
  )
}
