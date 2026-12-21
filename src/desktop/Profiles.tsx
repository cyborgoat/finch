import { Icon, Picker } from "./controls"
import { ModelGuide } from "./ModelGuide"
import { Progress } from "./Progress"
import { resolveUnsaved } from "./unsaved"
import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
} from "react"
import { version } from "../../package.json"
import { confirm } from "@tauri-apps/plugin-dialog"
import {
  AudioLines,
  Check,
  ChevronLeft,
  Copy,
  Feather,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import {
  call,
  client,
  httpWarning,
  mac,
  report,
  type Category,
  type Config,
  useText,
} from "./api"

type Profiles = { kind: Category; profiles: Config[] }

function TestNotice({
  error,
  kind,
  config,
  onContinue,
}: {
  error: string
  kind: Category
  config: Config
  onContinue?: () => void
}) {
  const t = useText()
  const panel = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState<"yes" | "manual">()
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" })
  }, [])

  // Display exactly what will be copied. Never include paths, keys or profile names.
  let origin = ""
  try {
    const url = new URL(config.url)
    if (url.protocol === "https:" || url.protocol === "http:")
      origin = url.origin
  } catch {
    // Validation errors may have no usable host.
  }
  const operation =
    kind === "speech"
      ? "Transcription"
      : config.protocol === "anthropic"
        ? "Anthropic Messages"
        : "OpenAI Chat Completions"
  const context = [
    `Finch ${version}`,
    mac ? "macOS" : "Windows",
    operation,
    origin,
  ]
    .filter(Boolean)
    .join(" · ")
  async function copy() {
    try {
      await navigator.clipboard.writeText(context + "\n" + error)
      setCopied("yes")
    } catch {
      setCopied("manual")
    }
  }
  return (
    <div className="testNotice" ref={panel}>
      <header>
        <strong>
          {onContinue
            ? t("Certificate warning", "证书警告")
            : t("Connection test failed", "连接测试失败")}
        </strong>
        <button className="link" onClick={copy}>
          {copied === "yes" ? <Check /> : <Copy />}
          {copied === "yes"
            ? t("Copied", "已复制")
            : t("Copy details", "复制详情")}
        </button>
      </header>
      <p role="alert" className={onContinue ? undefined : "danger"}>
        {error}
      </p>
      <small>{context}</small>
      {onContinue && (
        <>
          <p>
            {t(
              "Continuing skips certificate checks for this profile. Someone impersonating the server could read your API key and data.",
              "继续将跳过此配置的证书验证。冒充服务器的人可能会读取你的 API 密钥和数据。",
            )}
          </p>
          <button onClick={onContinue}>
            {t("Continue anyway", "仍然继续")}
          </button>
        </>
      )}
      {copied === "manual" && (
        <small role="status">
          {t(
            "Select the details and copy them manually.",
            "请选择详情并手动复制。",
          )}
        </small>
      )}
    </div>
  )
}

const blank: Config = {
  id: "",
  name: "",
  protocol: "openai",
  url: "",
  unverified_tls_url: null,
  model: "",
  format: "auto",
  mode: "fast",
  keyed: false,
  credential: null,
}

export type ProfileEditor = {
  dirty: boolean
  save: () => Promise<boolean>
  prompt: string
}

function ProfileSelect({
  profiles,
  kind,
  select,
}: Profiles & { select: (id: string) => void }) {
  const t = useText()
  return (
    <Picker
      label={
        kind === "speech"
          ? t("Active speech model profile", "当前语音识别模型配置")
          : t("Active language model profile", "当前语言模型配置")
      }
      title={profiles[0].url + " · " + profiles[0].model}
      value={profiles[0].id}
      options={profiles.map((p) => [p.id, p.name])}
      onChange={select}
    />
  )
}

export function QuickProfile({ profiles, kind }: Profiles) {
  const [pending, setPending] = useState(false)
  if (profiles.length < 2) return null
  return (
    <fieldset
      className="quickProfile"
      disabled={pending}
      onClick={(e) => e.stopPropagation()}
    >
      <ProfileSelect
        kind={kind}
        profiles={profiles}
        select={(id) => {
          setPending(true)
          void call("select_profile", { kind, id })
            .then((prefs) => client.setQueryData(["settings"], prefs))
            .catch(report)
            .finally(() => setPending(false))
        }}
      />
    </fieldset>
  )
}

function PrivacyNotice({ kind }: { kind: Category }) {
  const t = useText()
  return (
    <div className="modelPrivacy" role="note">
      <ShieldCheck aria-hidden="true" />
      <div>
        <strong>{t("What Finch sends", "Finch 会发送哪些数据")}</strong>
        {kind === "speech" ? (
          <p>
            {t(
              "Transcribe sends audio to the active speech service. Recording, importing and saving audio stay on this device.",
              "转写时，Finch 会将音频发送给当前语音服务。录制、导入和保存音频均在本机完成。",
            )}
          </p>
        ) : (
          <>
            <p>
              {t(
                "AI notes send the transcript, template and writing preferences to the active model.",
                "生成 AI 笔记时，Finch 会将转写文本、模板和写作偏好发送给当前模型。",
              )}
            </p>
            <p>
              {t(
                "Chat sends the saved transcript and notes, your question and relevant chat history. Switching providers sends that context to the new provider on your next question.",
                "对话会发送已保存的转写文本和笔记、你的问题及相关对话历史。切换服务后，下次提问时这些内容会发送给新服务。",
              )}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export function Connection({
  kind,
  profiles,
  ref,
  lock,
}: Profiles & {
  ref: Ref<ProfileEditor>
  lock: (locked: boolean) => void
}) {
  const t = useText()
  const speech = kind === "speech"
  const [draft, set] = useState(blank)
  const [inEditor, openEditor] = useState(false)
  const [key, setKey] = useState<string | null>(null)
  const [busy, run] = useState("")
  const [message, show] = useState<{
    error: boolean
    text: string
    test?: "failure" | "certificate"
  }>({ error: false, text: "" })
  const original = profiles.find((p) => p.id === draft.id)
  const editing = !!original
  const title = speech
    ? t("Speech model profiles", "语音识别模型配置")
    : t("Language model profiles", "语言模型配置")
  const baseUrl = draft.url.trim().replace(/\/+$/, "")
  const changedUrl = original?.url !== baseUrl
  const tlsWarning = t("Certificate verification off", "证书验证已关闭")
  const warning = httpWarning(draft.url, t)
  const clear = () => show({ error: false, text: "" })
  const navigate = (profile?: Config) => {
    openEditor(!!profile)
    set(profile ?? blank)
    setKey(null)
    clear()
  }
  const update = (patch: Partial<Config>, value = key) => {
    clear()
    set({ ...draft, ...patch })
    setKey(value)
  }
  const saved = original ?? blank
  const dirty =
    key !== null ||
    draft.name !== saved.name ||
    draft.url !== saved.url ||
    draft.unverified_tls_url !== saved.unverified_tls_url ||
    draft.model !== saved.model ||
    draft.protocol !== saved.protocol ||
    draft.mode !== saved.mode ||
    draft.format !== saved.format
  const prompt = editing
    ? t("Save changes to this model profile?", "保存对此模型配置的更改吗？")
    : t(
        "Save this new model profile and make it active?",
        "保存并启用此新模型配置吗？",
      )
  const save = async () => (await submit("save")) === true
  useImperativeHandle(ref, () => ({ dirty, save, prompt }))
  const guide = (
    <ModelGuide
      kind={kind}
      onUse={
        editing || dirty
          ? undefined
          : (example) => {
              openEditor(true)
              update(example, null)
            }
      }
    />
  )
  async function back() {
    if (!dirty || (await resolveUnsaved(t, prompt, save))) navigate()
  }
  async function submit(
    action: "switch" | "delete" | "test" | "continue" | "save",
    id = draft.id,
  ) {
    if (action === "delete" && original) {
      const next = original.id === profiles[0].id ? profiles[1] : undefined
      const msg =
        t(
          `Delete “${original.name}” and its stored key?`,
          `删除“${original.name}”及其保存的密钥？`,
        ) +
        (next
          ? t(` “${next.name}” will be active.`, `将切换至“${next.name}”。`)
          : "")
      if (!(await confirm(msg, { kind: "warning" }))) return
    }
    const testing = action === "test" || action === "continue"
    run(testing ? "test" : action)
    lock(true)
    clear()
    try {
      if (testing) {
        const config =
          action === "continue"
            ? { ...draft, unverified_tls_url: baseUrl }
            : draft
        if (action === "continue") set(config)
        const warning = await call("test_config", { kind, config, key })
        if (warning) {
          show({ error: false, text: warning, test: "certificate" })
        } else {
          show({
            error: false,
            text: config.unverified_tls_url
              ? t(
                  "Connected without certificate verification",
                  "连接成功，未验证证书",
                )
              : t("Connected", "连接成功"),
          })
        }
        return
      }
      const prefs =
        action === "save"
          ? await call("save_config", { kind, config: draft, key })
          : await call(
              action === "switch" ? "select_profile" : "delete_profile",
              { kind, id },
            )
      client.setQueryData(["settings"], prefs)
      navigate()
      return true
    } catch (e) {
      show({
        error: true,
        text: String(e),
        test: testing ? "failure" : undefined,
      })
    } finally {
      run("")
      lock(false)
    }
  }
  if (!inEditor) {
    return (
      <fieldset className="profileManager" disabled={!!busy}>
        <header className="profileBar">
          <h2>{title}</h2>
          {guide}
          <button className="primary" onClick={() => navigate(blank)}>
            <Plus />
            {t("Add profile", "添加配置")}
          </button>
        </header>
        {profiles.length === 0 ? (
          <div className="emptyProfiles">
            {speech ? <AudioLines /> : <Feather />}
            <h3>{t("No profiles yet", "暂无配置")}</h3>
            <p>
              {speech
                ? t(
                    "Add a speech model profile to turn your recordings into text.",
                    "请先添加语音识别模型配置，将录音转换为文字。",
                  )
                : t(
                    "Add a language model to generate notes and ask questions about recordings.",
                    "添加语言模型配置即可生成笔记并针对录音提问。",
                  )}
            </p>
          </div>
        ) : (
          <ul className="profileList" aria-label={title}>
            {profiles.map((profile, index) => (
              <li key={profile.id}>
                <div className="profileInfo">
                  <strong title={profile.name}>{profile.name}</strong>
                  <span title={profile.model}>
                    {profile.model}
                    {speech &&
                      (profile.mode === "fast"
                        ? t(" · Fast", " · 快速")
                        : t(" · Precise", " · 精准"))}
                  </span>
                  <span title={profile.url}>{profile.url}</span>
                  {profile.unverified_tls_url && (
                    <small className="danger">{tlsWarning}</small>
                  )}
                  {httpWarning(profile.url, t) && (
                    <small className="danger">
                      {t("Unencrypted HTTP", "未加密的 HTTP 连接")}
                    </small>
                  )}
                </div>
                {index === 0 ? (
                  <span className="profileActive">
                    <Check />
                    {t("Active", "使用中")}
                  </span>
                ) : (
                  <button
                    className="useProfile"
                    aria-label={t(
                      `Use ${profile.name}`,
                      `使用 ${profile.name}`,
                    )}
                    onClick={() => void submit("switch", profile.id)}
                  >
                    {t("Use profile", "切换")}
                  </button>
                )}
                <Icon
                  label={t(`Edit ${profile.name}`, `编辑 ${profile.name}`)}
                  onClick={() => navigate(profile)}
                >
                  <Pencil />
                </Icon>
              </li>
            ))}
          </ul>
        )}
        {message.error && (
          <p role="alert" className="danger">
            {message.text}
          </p>
        )}
        <PrivacyNotice kind={kind} />
      </fieldset>
    )
  }
  return (
    <fieldset className="stack connection" disabled={!!busy}>
      <header className="profileEditorBar">
        <Icon label={title} onClick={() => void back()}>
          <ChevronLeft />
        </Icon>
        <h2>
          {editing
            ? t("Edit profile", "编辑配置")
            : t("Add profile", "添加配置")}
        </h2>
        {guide}
      </header>
      <label>
        {t("Profile name", "配置名称")}
        <input
          autoFocus
          value={draft.name}
          placeholder={t("Work", "工作")}
          maxLength={80}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <label>
        {t("Base URL", "接口地址")}
        <input
          value={draft.url}
          type="url"
          spellCheck={false}
          placeholder={
            draft.protocol === "anthropic"
              ? "https://api.anthropic.com"
              : "https://api.openai.com/v1"
          }
          onChange={(e) =>
            update({ url: e.target.value, unverified_tls_url: null }, null)
          }
        />
      </label>
      {warning && <small className="danger">{warning}</small>}
      {draft.unverified_tls_url && (
        <div className="row">
          <small className="danger">{tlsWarning}</small>
          <button
            className="link"
            onClick={() => update({ unverified_tls_url: null })}
          >
            {t("Enable verification", "启用验证")}
          </button>
        </div>
      )}
      <label>
        {t("Model ID", "模型 ID")}
        <input
          value={draft.model}
          spellCheck={false}
          placeholder={
            speech
              ? "whisper-1"
              : draft.protocol === "anthropic"
                ? "claude-sonnet-4-6"
                : "gpt-4.1-mini"
          }
          onChange={(e) => update({ model: e.target.value })}
        />
      </label>
      <div className="keyField">
        <label>
          {t("API key", "API 密钥")}
          <input
            type="password"
            autoComplete="off"
            value={key ?? ""}
            placeholder={
              original?.keyed && key === null
                ? changedUrl
                  ? t(
                      "New endpoint · enter a new key",
                      "地址已更改 · 请输入新密钥",
                    )
                  : t(
                      "Saved securely · type to replace",
                      "已安全存储 · 输入以替换",
                    )
                : original?.keyed && key === ""
                  ? t("Key will be removed on save", "保存后将移除密钥")
                  : t("Optional for keyless endpoints", "无需验证的接口可留空")
            }
            onChange={(e) => update({}, e.target.value || null)}
          />
        </label>
        {original?.keyed && (
          <button
            className="link"
            onClick={() => update({}, key === "" ? null : "")}
          >
            {key === ""
              ? t("Undo removal", "撤销移除")
              : t("Remove key", "移除密钥")}
          </button>
        )}
      </div>
      {speech ? (
        <>
          <div className="row">
            <Picker<Config["mode"]>
              label={t("Processing mode", "处理模式")}
              showLabel
              value={draft.mode}
              onChange={(mode) => update({ mode })}
              options={[
                ["fast", t("Fast", "快速")],
                ["precise", t("Precise", "精准")],
              ]}
            />
            <Picker
              label={t("Response format", "响应格式")}
              showLabel
              value={draft.format || "auto"}
              onChange={(format) => update({ format })}
              options={[
                ["auto", t("Model default", "模型默认")],
                ["verbose_json", `verbose_json · ${t("Timestamps", "时间戳")}`],
                ["diarized_json", `diarized_json · ${t("Speakers", "说话人")}`],
                ["text", "text"],
              ]}
            />
          </div>
          <p>
            {draft.mode === "fast"
              ? t(
                  "Preview text while speakers are identified. Estimated turn boundaries are marked ≈.",
                  "区分说话人的同时预览文字。估算的发言时间将标记为 ≈。",
                )
              : t(
                  "With speaker separation on, transcribe each turn separately. This can take longer and increase API usage.",
                  "启用说话人区分后逐段转写，可能耗时更长并增加 API 用量。",
                )}
          </p>
        </>
      ) : (
        <details>
          <summary>
            {t("Advanced", "高级")} ·{" "}
            {draft.protocol === "anthropic"
              ? "Anthropic Messages"
              : "OpenAI Chat Completions"}
          </summary>
          <Picker
            label={t("API format", "API 格式")}
            showLabel
            value={draft.protocol}
            onChange={(protocol) => update({ protocol })}
            options={[
              ["openai", "OpenAI Chat Completions"],
              ["anthropic", "Anthropic Messages"],
            ]}
          />
        </details>
      )}
      <small>
        {speech
          ? t("Test sends a short sample clip.", "测试使用内置音频片段。")
          : t("Test sends a short prompt.", "测试使用简短提示词。")}{" "}
        {t("API usage may incur charges.", "可能产生 API 费用。")}
      </small>
      {busy === "test" && (
        <Progress label={t("Testing connection", "正在测试连接")} />
      )}
      {message.test ? (
        <TestNotice
          error={message.text}
          kind={kind}
          config={draft}
          onContinue={
            message.test === "certificate"
              ? () => void submit("continue")
              : undefined
          }
        />
      ) : (
        message.text && (
          <span role="status" className={message.error ? "danger" : "success"}>
            {message.text}
          </span>
        )
      )}
      <footer>
        {editing && (
          <button
            className="plain danger"
            onClick={() => void submit("delete")}
          >
            <Trash2 />
            {t("Delete", "删除")}
          </button>
        )}
        <button onClick={() => void back()}>{t("Cancel", "取消")}</button>
        <button onClick={() => void submit("test")}>
          {busy === "test"
            ? t("Testing…", "测试中…")
            : t("Test connection", "测试连接")}
        </button>
        <button className="primary" onClick={() => void submit("save")}>
          {editing
            ? t("Save changes", "保存更改")
            : t("Save & use", "保存并使用")}
        </button>
      </footer>
      <PrivacyNotice kind={kind} />
    </fieldset>
  )
}
