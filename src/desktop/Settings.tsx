import { About } from "./About"
import { Connection, type ProfileEditor } from "./Profiles"
import { Templates } from "./Templates"
import { Vocabulary } from "./Vocabulary"
import { Voices } from "./Voices"
import { SoundCheck } from "./SoundCheck"
import { FolderSettings } from "./FolderSettings"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import {
  useEffect,
  useState,
  useRef,
  useImperativeHandle,
  type Ref,
} from "react"
import {
  BookOpen,
  UsersRound,
  FolderOpen,
  AudioLines,
  Mic,
  MessagesSquare,
  Info,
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
import { Toaster } from "sonner"

export function Preferences({
  ref,
  prefs,
  initial,
  recording,
  libraryBusy,
  close,
}: {
  ref: Ref<ExitGuard>
  prefs: Settings
  initial: Tab
  recording: boolean
  libraryBusy: boolean
  close: () => void
}) {
  const [templates, showTemplates] = useState(false)
  const profile = useRef<ProfileEditor>(null)
  const vocabulary = useRef<ExitGuard>(null)
  const template = useRef<ExitGuard>(null)
  const sound = useRef<ExitGuard>(null)
  const [locked, lock] = useState(false)
  const [tab, setTab] = useState<Tab>(initial)
  const [search, filter] = useState("")
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const pending = useRef<Promise<void>>(Promise.resolve())
  const failures = useRef(0)
  const name = useRef<HTMLInputElement>(null)
  const t = useText()
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 1800)
    return () => clearTimeout(timer)
  }, [saved])

  // Serialize quick changes and merge each patch with the latest saved settings.
  function save(patch: Partial<Settings>) {
    setSaved(false)
    setError("")
    const request = pending.current.then(async () => {
      const latest = client.getQueryData<Settings>(["settings"]) ?? prefs
      const result = await call("preferences", {
        prefs: { ...latest, ...patch },
      })
      client.setQueryData(["settings"], result)
      setSaved(true)
    })
    pending.current = request.catch((e) => {
      failures.current++
      setSaved(false)
      setError(String(e))
      if (patch.name !== undefined && name.current)
        name.current.value = prefs.name
    })
    return pending.current
  }
  async function canLeave(next?: Tab) {
    if (locked || next === tab) return false
    const before = failures.current
    name.current?.blur()
    if (sound.current && !(await sound.current.canLeave())) return false
    await pending.current
    if (failures.current !== before) return false
    if (vocabulary.current && !(await vocabulary.current.canLeave()))
      return false
    if (template.current && !(await template.current.canLeave())) return false
    const editor = profile.current
    return !editor?.dirty || resolveUnsaved(t, editor.prompt, editor.save)
  }
  useImperativeHandle(ref, () => ({ canLeave }))
  async function leave(next?: Tab) {
    if (!(await canLeave(next))) return
    if (next) {
      setError("")
      setSaved(false)
      filter("")
      setTab(next)
    } else close()
  }
  const tabs = [
    [
      "general",
      t("General", "通用"),
      SlidersHorizontal,
      "your name interface language transcript language 你的名字 界面语言 转写语言",
    ],
    [
      "appearance",
      t("Appearance", "外观"),
      Palette,
      "theme dark light reading text size density 主题 深色 浅色 阅读字号 界面密度",
    ],
    [
      "sound",
      t("Sound check", "声音测试"),
      Mic,
      "recording microphone mic system audio volume level test input gain 录音 麦克风 系统声音 音频 音量 电平 增益 试音",
    ],
    [
      "speech",
      t("Speech models", "语音模型"),
      AudioLines,
      "asr transcription processing fast precise response format base url model id api key profile certificate tls 接口地址 模型 ID API 密钥 语音识别 转写 快速 精准 响应格式 证书 密钥 接口 配置",
    ],
    [
      "llm",
      t("Language models", "语言模型"),
      MessagesSquare,
      "llm chat model api format API 格式 advanced spelling check idle timeout minutes 拼写检查 无响应超时 超时时间 分钟 thinking effort reasoning 高级设置 思考强度 推理 context window 32k 64k 128k 256k 32768 65536 131072 262144 max output tokens generation limit anthropic openai base url model id api key profile certificate tls 接口地址 模型 ID API 密钥 对话 大语言模型 上下文窗口 最大输出令牌数 证书 密钥 接口 配置",
    ],
    [
      "vocabulary",
      t("Vocabulary", "词汇表"),
      BookOpen,
      "import file format guide txt csv tsv 导入 文件格式指南 dictionary spelling names mishearings corrections transcript find variants check spelling 词典 拼写 更正 转写 术语 查找变体 检查拼写",
    ],
    [
      "speakers",
      t("Speakers", "说话人"),
      UsersRound,
      "voiceprint diarization matching separation 声纹 匹配 区分",
    ],
    [
      "notes",
      t("Notes", "笔记"),
      NotebookPen,
      "templates summary style format language autosave 模板 摘要 风格 格式 语言 自动保存",
    ],
    [
      "storage",
      t("Storage", "存储"),
      FolderOpen,
      "data folder files recordings library libraries disk space migrate migration start fresh 数据 文件夹 录音库 空间 迁移 全新开始",
    ],
    ["shortcuts", t("Shortcuts", "快捷键"), Keyboard, "keyboard hotkeys 键盘"],
    [
      "about",
      t("About", "关于"),
      Info,
      "finch version update release download install github source license documentation help issues diagnostics 版本 更新 下载 安装 源码 许可 文档 帮助 反馈 诊断",
    ],
  ] as const
  const query = search
    .trim()
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, "$1")
  const matches = tabs.filter(([id, title, , terms]) =>
    query
      .split(/\s+/)
      .every((word) =>
        (id + " " + title + " " + terms).toLowerCase().includes(word),
      ),
  )
  const groups = {
    sound: t("AI & recording", "AI 与录音"),
    storage: t("System", "系统"),
  }
  const searchLabel = t("Search settings", "搜索设置")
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
        value={prefs[k]}
        options={options}
        onChange={(value) => void save({ [k]: value })}
      />
    )
  }
  return (
    <Modal title={t("Settings", "设置")} close={() => void leave()} wide>
      <div className="preferences">
        <nav aria-label={t("Settings", "设置")}>
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={search}
              onChange={(e) => filter(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === "Enter" && query && matches.length) {
                  if (matches[0][0] === tab) filter("")
                  else void leave(matches[0][0])
                }
                if (e.key === "Escape" && search) {
                  e.preventDefault()
                  filter("")
                }
              }}
            />
          </label>
          {matches.map(([id, title, Symbol]) => (
            <div key={id}>
              {!query && (id === "sound" || id === "storage") && (
                <h3>{groups[id]}</h3>
              )}
              <button
                className={tab === id ? "active" : ""}
                aria-current={tab === id ? "page" : undefined}
                disabled={locked}
                onClick={() => {
                  if (id === tab) filter("")
                  else void leave(id)
                }}
              >
                <Symbol />
                {title}
              </button>
            </div>
          ))}
          {!matches.length && (
            <p role="status">{t("No matching settings", "没有匹配的设置")}</p>
          )}
        </nav>
        <section key={tab}>
          {error && (
            <p role="alert" className="danger">
              {error}
            </p>
          )}
          {tab !== "speech" && tab !== "llm" && (
            <h2>
              {tabs.find(([k]) => k === tab)?.[1]}
              {saved && (
                <small className="success" role="status">
                  <Check />
                  {t("Saved", "已保存")}
                </small>
              )}
            </h2>
          )}
          {tab === "about" ? (
            <About />
          ) : tab === "shortcuts" ? (
            <Shortcuts />
          ) : tab === "storage" ? (
            <FolderSettings blocked={libraryBusy} lock={lock} />
          ) : tab === "vocabulary" ? (
            <Vocabulary ref={vocabulary} entries={prefs.vocabulary ?? []} />
          ) : tab === "speakers" ? (
            <Voices blocked={recording} prefs={prefs} lock={lock} save={save} />
          ) : tab === "sound" ? (
            <SoundCheck
              ref={sound}
              blocked={recording}
              saved={prefs.recording_volume}
              save={save}
              lock={lock}
            />
          ) : tab === "speech" || tab === "llm" ? (
            <Connection
              vocabulary={prefs.vocabulary ?? []}
              profiles={prefs[tab]}
              kind={tab}
              lock={lock}
              ref={profile}
            />
          ) : (
            <div className="stack settingRows">
              {tab === "appearance" ? (
                <AppearanceSettings
                  value={prefs.appearance}
                  change={(appearance) => void save({ appearance })}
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
                      ref={name}
                      defaultValue={prefs.name}
                      placeholder={t("Me", "我")}
                      onBlur={(e) => {
                        if (e.target.value !== prefs.name)
                          void save({ name: e.target.value })
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing)
                          e.currentTarget.blur()
                      }}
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
                      "录音、笔记和对话存储在本机，API key 保存在系统凭据库中。",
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
                  <p>
                    {prefs.style === "concise"
                      ? t(
                          "A brief overview and up to five key outcomes.",
                          "简短概述和至多五项主要结论。",
                        )
                      : prefs.style === "detailed"
                        ? t(
                            "Explore each topic in depth, including alternatives, trade-offs and reasons for decisions.",
                            "按议题深入梳理备选方案、权衡和决策依据。",
                          )
                        : t(
                            "A short overview, then decisions, owners, dates and open questions by topic.",
                            "简要概述后，按议题整理决定、负责人、日期和未决问题。",
                          )}
                  </p>
                  {select("format", t("Summary format", "摘要格式"), [
                    ["bullets", t("Bullets", "项目列表")],
                    ["paragraphs", t("Paragraphs", "段落")],
                  ])}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={prefs.autosave}
                      onChange={(e) =>
                        void save({ autosave: e.target.checked })
                      }
                    />
                    {t("Automatically save notes", "自动保存笔记")}
                  </label>
                </>
              )}
            </div>
          )}
        </section>
      </div>
      {/* The native modal sits above the workspace toaster. */}
      <Toaster
        id="connection-test"
        theme={prefs.appearance.theme}
        position="bottom-right"
        className="connectionToasts"
        offset={16}
        richColors
        hotkey={[]}
        containerAriaLabel={t("Connection test", "连接测试")}
      />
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
    [t("Find in transcript or note", "在转写或笔记中查找"), mod + "F"],
    [t("Search library", "搜索录音库"), mod + "Shift+F"],
    [t("Settings", "设置"), mod + ","],
    [t("Next transcript match", "下一处转写匹配"), "Enter"],
    [t("Previous transcript match", "上一处转写匹配"), "Shift + Enter"],
    [t("Toggle Chat sidebar", "切换对话侧栏"), mod + "J"],
    [
      t("Annotate current transcript segment", "为当前转写片段添加旁注"),
      mod + "Shift+M",
    ],
    [t("Toggle note Edit / View", "切换笔记编辑与阅读"), mod + "Shift+E"],
    [t("Zoom note text", "缩放笔记文字"), mod + "+ / −"],
    [t("Zoom over a note", "在笔记上缩放"), mod + t("Scroll", "滚轮")],
    [t("Reset note text size", "重置笔记字号"), mod + "0"],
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
