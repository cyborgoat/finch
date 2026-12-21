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
  Eye,
  EyeOff,
  Feather,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import {
  call,
  client,
  connectionWarning,
  contextWindows,
  httpWarning,
  mac,
  providerMessage,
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

type TestResult = { ok: boolean; ms: number; at: number }
function LastTest({ result }: { result?: TestResult }) {
  const t = useText()
  if (!result) return null
  return (
    <small className={result.ok ? "success" : "danger"}>
      {result.ok ? t("Test passed", "测试通过") : t("Test failed", "测试失败")}{" "}
      · {result.ms} ms ·{" "}
      {new Date(result.at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}
    </small>
  )
}

// Providers may describe 128K as either 128,000 or 131,072 tokens.
// The backend always caps the budget at the exact detected limit.
function availableWindows(limit: number | null) {
  return contextWindows.filter(
    (size) => size === "32K" || !limit || parseInt(size) * 1000 <= limit,
  )
}
function contextSize(profile: Config) {
  return Math.min(
    parseInt(profile.context_window) * 1024,
    profile.model_context_limit ?? Infinity,
  )
}
const tokenPresets = [4096, 8192, 16384, 32768]
const blank: Config = {
  id: "",
  name: "",
  protocol: "openai",
  url: "",
  unverified_tls_url: null,
  model: "",
  context_window: "32K",
  model_context_limit: null,
  max_output_tokens: null,
  legacy_max_tokens: false,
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
  const [customTokens, setCustomTokens] = useState<string | null>(null)
  const [revealed, reveal] = useState(false)
  const [tested, recordTest] = useState<TestResult>()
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
    ? t("Speech models", "语音模型")
    : t("Language models", "语言模型")
  const baseUrl = draft.url.trim().replace(/\/+$/, "")
  const changedUrl = original?.url !== baseUrl
  const warning = httpWarning(draft.url, t)
  const clear = () => show({ error: false, text: "" })
  const navigate = (profile?: Config) => {
    openEditor(!!profile)
    reveal(false)
    recordTest(
      profile?.id
        ? client.getQueryData<TestResult>(["last-test", kind, profile.id])
        : undefined,
    )
    set(profile ?? blank)
    const limit = profile?.max_output_tokens
    setCustomTokens(
      limit && !tokenPresets.includes(limit) ? String(limit) : null,
    )
    setKey(null)
    clear()
  }
  const update = (patch: Partial<Config>, value = key) => {
    clear()
    recordTest(undefined)
    if (!value || patch.url !== undefined) reveal(false)
    const changedModel =
      patch.model !== undefined ||
      patch.url !== undefined ||
      patch.protocol !== undefined ||
      value !== key
    set({
      ...draft,
      ...patch,
      ...(changedModel && { model_context_limit: null }),
    })
    setKey(value)
  }
  const saved = original ?? blank
  const invalidLimit =
    customTokens !== null &&
    (!/^\d+$/.test(customTokens) ||
      Number(customTokens) < 1 ||
      Number(customTokens) > 4294967295)
  const outputTooLarge =
    !speech &&
    !invalidLimit &&
    (draft.max_output_tokens ?? (draft.protocol === "anthropic" ? 4096 : 0)) >=
      contextSize(draft)
  const dirty =
    key !== null ||
    invalidLimit ||
    draft.context_window !== saved.context_window ||
    draft.model_context_limit !== saved.model_context_limit ||
    draft.max_output_tokens !== saved.max_output_tokens ||
    draft.legacy_max_tokens !== saved.legacy_max_tokens ||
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
    if ((testing || action === "save") && (invalidLimit || outputTooLarge))
      return false
    const started = performance.now()
    function finishTest(ok: boolean) {
      const result = {
        ok,
        ms: Math.round(performance.now() - started),
        at: Date.now(),
      }
      recordTest(result)
      if (editing && !dirty && action !== "continue")
        client.setQueryData(["last-test", kind, draft.id], result)
    }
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
        const { warning, context_limit } = await call("test_config", {
          kind,
          config,
          key,
        })
        if (!speech && !warning && context_limit) {
          const sizes = availableWindows(context_limit)
          set({
            ...config,
            model_context_limit: context_limit,
            context_window: sizes.includes(config.context_window)
              ? config.context_window
              : sizes[sizes.length - 1],
          })
        }
        finishTest(!warning)
        if (warning) {
          show({ error: false, text: warning, test: "certificate" })
        } else {
          const connected = config.unverified_tls_url
            ? t(
                "Connected without certificate verification",
                "连接成功，未验证证书",
              )
            : t("Connected", "连接成功")
          show({
            error: false,
            text: speech
              ? connected
              : connected +
                " · " +
                (context_limit
                  ? t(
                      `${context_limit.toLocaleString()} context tokens`,
                      `上下文上限 ${context_limit.toLocaleString()} 个令牌`,
                    )
                  : t("Context limit unknown", "上下文上限未知")),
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
      if (action === "save" || action === "delete") {
        const queryKey = ["last-test", kind, draft.id || prefs[kind][0].id]
        if (action === "save" && tested) client.setQueryData(queryKey, tested)
        else client.removeQueries({ queryKey })
      }
      client.setQueryData(["settings"], prefs)
      navigate()
      return true
    } catch (e) {
      if (testing) finishTest(false)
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
              <li
                key={profile.id}
                className={index === 0 ? "currentProfile" : undefined}
              >
                <button
                  type="button"
                  className="profileChoice"
                  aria-pressed={index === 0}
                  aria-disabled={index === 0}
                  onClick={() => {
                    if (index !== 0) void submit("switch", profile.id)
                  }}
                >
                  <span className="profileInfo">
                    <strong title={profile.name}>{profile.name}</strong>
                    <span title={profile.model}>
                      {profile.model}
                      {!speech && (
                        <>
                          {" "}
                          ·{" "}
                          {contextSize(profile) < 32000
                            ? contextSize(profile).toLocaleString()
                            : profile.context_window}{" "}
                          {t("context", "上下文")}
                        </>
                      )}
                      {!speech &&
                        !profile.max_output_tokens &&
                        (profile.protocol === "anthropic"
                          ? t(" · 4,096 output", " · 输出 4,096")
                          : t(" · Auto output", " · 自动输出"))}
                      {!speech &&
                        profile.max_output_tokens &&
                        t(
                          ` · ${profile.max_output_tokens.toLocaleString()} output`,
                          ` · 输出 ${profile.max_output_tokens.toLocaleString()}`,
                        )}
                      {speech &&
                        (profile.mode === "fast"
                          ? t(" · Fast", " · 快速")
                          : t(" · Precise", " · 精准"))}
                    </span>
                    <span title={profile.url}>{profile.url}</span>
                    <LastTest
                      result={client.getQueryData<TestResult>([
                        "last-test",
                        kind,
                        profile.id,
                      ])}
                    />
                    {connectionWarning(profile, t) && (
                      <small className="danger">
                        {connectionWarning(profile, t)}
                      </small>
                    )}
                  </span>
                  <span className="profileStatus">
                    {index === 0 ? (
                      <>
                        <Check />
                        {t("Active", "使用中")}
                      </>
                    ) : (
                      t("Use profile", "切换")
                    )}
                  </span>
                </button>
                <Icon
                  label={t(`Duplicate ${profile.name}`, `复制 ${profile.name}`)}
                  onClick={() => {
                    const suffix = t(" copy", " 副本")
                    let name = profile.name.slice(0, 70) + suffix
                    let n = 2
                    while (
                      profiles.some(
                        (p) => p.name.toLowerCase() === name.toLowerCase(),
                      )
                    )
                      name = profile.name.slice(0, 70) + suffix + " " + n++
                    navigate({
                      ...profile,
                      name,
                      id: "",
                      keyed: false,
                      credential: null,
                      unverified_tls_url: null,
                      model_context_limit: null,
                    })
                  }}
                >
                  <Copy />
                </Icon>
                <button
                  className="editProfile"
                  aria-label={t(`Edit ${profile.name}`, `编辑 ${profile.name}`)}
                  onClick={() => navigate(profile)}
                >
                  <Pencil />
                  {t("Edit", "编辑")}
                </button>
              </li>
            ))}
          </ul>
        )}
        {message.error && (
          <p role="alert" className="danger">
            {providerMessage(message.text, t)}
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
      <div className="row profileIdentity">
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
        {!speech && (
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
        )}
      </div>
      <h3>{speech ? t("Transcription", "转写") : t("Generation", "生成")}</h3>
      <div className="row profileIdentity">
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
      </div>
      {!speech && (
        <div className="row profileIdentity">
          <Picker<Config["context_window"]>
            label={t("Context window", "上下文窗口")}
            showLabel
            value={draft.context_window}
            options={availableWindows(draft.model_context_limit).map(
              (size) =>
                [
                  size,
                  size !== "32K"
                    ? size
                    : draft.model_context_limit &&
                        draft.model_context_limit < 32000
                      ? t(
                          `${draft.model_context_limit.toLocaleString()} (model limit)`,
                          `${draft.model_context_limit.toLocaleString()}（模型上限）`,
                        )
                      : t("32K (default)", "32K（默认）"),
                ] as const,
            )}
            onChange={(context_window) => update({ context_window })}
          />
          <Picker
            label={t("Max output tokens", "最大输出令牌数")}
            showLabel
            value={
              customTokens !== null
                ? "custom"
                : String(draft.max_output_tokens ?? "auto")
            }
            options={[
              [
                "auto",
                draft.protocol === "anthropic"
                  ? t("Default (4,096)", "默认（4,096）")
                  : t("Auto (provider default)", "自动（服务商默认值）"),
              ],
              ...tokenPresets.map(
                (n) => [String(n), n.toLocaleString()] as const,
              ),
              ["custom", t("Custom", "自定义")],
            ]}
            onChange={(choice) => {
              setCustomTokens(choice === "custom" ? "" : null)
              update({
                max_output_tokens:
                  choice === "auto" || choice === "custom"
                    ? null
                    : Number(choice),
              })
            }}
          />
        </div>
      )}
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
        <>
          {customTokens !== null && (
            <label>
              {t("Custom limit", "自定义上限")}
              <input
                autoFocus
                inputMode="numeric"
                placeholder="8192"
                value={customTokens}
                aria-invalid={invalidLimit}
                onChange={(e) => {
                  const text = e.target.value
                  setCustomTokens(text)
                  update({ max_output_tokens: Number(text) })
                }}
              />
            </label>
          )}
          {invalidLimit ? (
            <small role="alert" className="danger">
              {t(
                "Enter a positive whole number within your model’s limit.",
                "请输入模型支持范围内的正整数。",
              )}
            </small>
          ) : outputTooLarge ? (
            <small role="alert" className="danger">
              {t(
                "Leave room for the input. Lower Max output tokens or choose a larger supported context window.",
                "请为输入预留空间。降低最大输出令牌数，或选择模型支持的更大上下文窗口。",
              )}
            </small>
          ) : (
            <small>
              {t(
                "Context covers the input and reply for Chat and AI notes.",
                "对话和 AI 笔记的上下文包括输入和回复。",
              )}{" "}
              {draft.model_context_limit
                ? t(
                    `Detected model limit of ${draft.model_context_limit.toLocaleString()} tokens. Finch will use up to ${contextSize(draft).toLocaleString()}.`,
                    `检测到模型上限为 ${draft.model_context_limit.toLocaleString()} 个令牌。Finch 最多使用 ${contextSize(draft).toLocaleString()} 个。`,
                  )
                : t(
                    "Choose a size your server supports. Use Test connection to check its limit.",
                    "请选择服务器支持的大小。测试连接时将尝试检测模型上限。",
                  )}
            </small>
          )}
          {draft.protocol === "openai" &&
            draft.max_output_tokens !== null &&
            !invalidLimit && (
              <details>
                <summary>{t("Advanced compatibility", "高级兼容设置")}</summary>
                <Picker
                  label={t("Output limit parameter", "输出上限参数")}
                  showLabel
                  value={
                    draft.legacy_max_tokens
                      ? "max_tokens"
                      : "max_completion_tokens"
                  }
                  onChange={(field) =>
                    update({ legacy_max_tokens: field === "max_tokens" })
                  }
                  options={[
                    ["max_completion_tokens", "max_completion_tokens"],
                    [
                      "max_tokens",
                      t("max_tokens (legacy)", "max_tokens（旧版）"),
                    ],
                  ]}
                />
              </details>
            )}
        </>
      )}
      <h3>{t("Connection", "连接")}</h3>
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
          <small className="danger">
            {t("Certificate verification off", "证书验证已关闭")}
          </small>
          <button
            className="link"
            onClick={() => update({ unverified_tls_url: null })}
          >
            {t("Enable verification", "启用验证")}
          </button>
        </div>
      )}
      <div className="keyField">
        <label>
          {t("API key", "API 密钥")}
          <input
            type={revealed ? "text" : "password"}
            spellCheck={false}
            autoCapitalize="none"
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
        {key && (
          <Icon
            label={
              revealed
                ? t("Hide key", "隐藏密钥")
                : t("Show entered key", "显示输入的密钥")
            }
            onClick={() => reveal(!revealed)}
          >
            {revealed ? <EyeOff /> : <Eye />}
          </Icon>
        )}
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
      <small>
        {speech
          ? t("Test sends a short sample clip.", "测试使用内置音频片段。")
          : t("Test sends a short prompt.", "测试使用简短提示词。")}{" "}
        {t("API usage may incur charges.", "可能产生 API 费用。")}
      </small>
      <PrivacyNotice kind={kind} />
      <div className="profileActions">
        {busy !== "test" && !message.test && !message.text && (
          <LastTest result={tested} />
        )}
        {busy === "test" && (
          <Progress label={t("Testing connection", "正在测试连接")} />
        )}
        {message.test ? (
          <TestNotice
            error={providerMessage(message.text, t)}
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
            <span
              role="status"
              className={message.error ? "danger" : "success"}
            >
              {providerMessage(message.text, t)}
              {tested && !message.error && ` · ${tested.ms} ms`}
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
          <button
            disabled={invalidLimit || outputTooLarge}
            onClick={() => void submit("test")}
          >
            {busy === "test"
              ? t("Testing…", "测试中…")
              : t("Test connection", "测试连接")}
          </button>
          <button
            className="primary"
            disabled={invalidLimit || outputTooLarge}
            onClick={() => void submit("save")}
          >
            {editing
              ? t("Save changes", "保存更改")
              : t("Save & use", "保存并使用")}
          </button>
        </footer>
      </div>
    </fieldset>
  )
}
