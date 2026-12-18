import { Connection, discardChanges } from "./Profiles"
import { Templates } from "./Templates"
import { Voices } from "./Voices"
import { useState } from "react"
import {
  UsersRound,
  Cpu,
  SlidersHorizontal,
  LayoutTemplate,
  NotebookPen,
} from "lucide-react"
import { call, client, type Settings, type Tab, useText } from "./api"
import { HelpTip, Modal, Picker } from "./controls"

export function Preferences({
  prefs,
  initial,
  close,
}: {
  prefs: Settings
  initial: Tab
  close: () => void
}) {
  const [templates, showTemplates] = useState(false)
  const [dirty, markDirty] = useState(false)
  const [locked, lock] = useState(false)
  const [tab, setTab] = useState<Tab>(initial)
  const [draft, set] = useState(prefs)
  const [error, setError] = useState("")
  const t = useText()
  async function leave(next?: Tab) {
    if (locked || next === tab || (dirty && !(await discardChanges(t)))) return
    markDirty(false)
    if (next) setTab(next)
    else close()
  }
  const tabs = [
    ["general", t("General", "通用"), SlidersHorizontal],
    ["speech", t("Models", "模型"), Cpu],
    ["speakers", t("Speakers", "说话人"), UsersRound],

    ["notes", t("Notes", "笔记"), NotebookPen],
  ] as const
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
              className={
                tab === id || (id === "speech" && tab === "llm") ? "active" : ""
              }
              disabled={locked}
              onClick={() =>
                void leave(id === "speech" && tab === "llm" ? tab : id)
              }
            >
              <Symbol />
              {title}
            </button>
          ))}
        </nav>
        <section key={tab}>
          {tab !== "speech" && tab !== "llm" && (
            <h2>{tabs.find(([k]) => k === tab)?.[1]}</h2>
          )}
          {tab === "speakers" ? (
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
                      ? t("Transcription", "转写")
                      : t("AI model", "AI 模型")}
                  </button>
                ))}
              </div>
              <Connection
                profiles={prefs[tab]}
                kind={tab}
                lock={lock}
                dirty={dirty}
                markDirty={markDirty}
              />
            </>
          ) : (
            <div className="stack">
              {tab === "general" ? (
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
                          "With voice matching on, Finch labels your speech with this name. Leave it blank to use “Me”. Finch also sends your name to your AI model when you generate a meeting summary.",
                          "开启声纹匹配后，Finch 会用这个名字标记你的发言。留空时显示“我”。生成会议摘要时，Finch 也会将你的名字发送给所选的 AI 模型。",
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
              {error && <p className="danger">{error}</p>}
              <footer>
                <button
                  className="primary"
                  onClick={() =>
                    call("preferences", {
                      prefs: {
                        ...draft,
                        diarization: prefs.diarization,
                        match_voice: prefs.match_voice,
                      },
                    })
                      .then(() =>
                        client.invalidateQueries({ queryKey: ["settings"] }),
                      )
                      .then(close)
                      .catch((e) => setError(String(e)))
                  }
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
