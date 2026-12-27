import { useQuery } from "@tanstack/react-query"
import { labels } from "./labels"
import { Icon, Menu, Picker } from "./controls"
import { ModelGuide } from "./ModelGuide"
import { toast } from "sonner"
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
  ChevronDown,
  Settings2,
  CircleCheck,
  CircleX,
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
  activeProfile,
  call,
  client,
  contextWindows,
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
              "继续将跳过此配置的证书验证。冒充服务器的人可能会读取你的 API key 和数据。",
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

const toasterId = "connection-test"
type TestResult = {
  status: "success" | "failure"
  ms: number
  at: number
  context?: number | null
  output?: number | null
}
function LastTest({
  result,
  inline = false,
}: {
  result?: TestResult
  inline?: boolean
}) {
  const t = useText()
  if (!result) return null
  const { status, context, output } = result
  const [StatusIcon, label] = (
    {
      success: [
        CircleCheck,
        inline ? t("Connected", "连接成功") : t("Test passed", "测试通过"),
      ],
      failure: [CircleX, t("Test failed", "测试失败")],
    } as const
  )[status]
  return (
    <>
      <small className="testResult" data-status={status}>
        <span>
          <StatusIcon aria-hidden="true" />
          {label}
        </span>
        <span>
          {result.ms} ms
          {!inline &&
            " · " +
              new Date(result.at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
        </span>
      </small>
      {inline && !!(context || output) && (
        <small className="testLimits">
          {[
            context &&
              t(
                `Context ${context.toLocaleString()}`,
                `上下文 ${context.toLocaleString()}`,
              ),
            output &&
              t(
                `Output ${output.toLocaleString()}`,
                `输出 ${output.toLocaleString()}`,
              ),
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      )}
    </>
  )
}

// Keep the saved preset IDs, but display the exact budget used by Rust.
function presetTokens(size: (typeof contextWindows)[number]) {
  return parseInt(size, 10) * 1024
}
function availableWindows(limit: number | null) {
  if (!limit) return contextWindows
  // The first preset at or above the model limit represents that exact limit.
  const last = contextWindows.findIndex((size) => presetTokens(size) >= limit)
  return last < 0 ? contextWindows : contextWindows.slice(0, last + 1)
}
function autoLabel(limit: number | null, t: ReturnType<typeof useText>) {
  return limit
    ? t(`Auto (${limit.toLocaleString()})`, `自动（${limit.toLocaleString()}）`)
    : t("Auto", "自动")
}
function contextLabel(profile: Config, t: ReturnType<typeof useText>) {
  const size = profile.context_window
  if (size === "auto") return autoLabel(profile.model_context_limit, t)
  return Math.min(
    presetTokens(size),
    profile.model_context_limit ?? Infinity,
  ).toLocaleString()
}
const tokenPresets = [4096, 8192, 16384, 32768]
const blank: Config = {
  id: "",
  name: "",
  protocol: "openai",
  url: "",
  unverified_tls_url: null,
  model: "",
  context_window: "auto",
  thinking_effort: "auto",
  model_output_limit: null,
  model_context_limit: null,
  max_output_tokens: null,
  spelling_timeout_minutes: null,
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
      value={profiles[0].id}
      options={profiles.map((p) => [
        p.id,
        p.name,
        p.model + " · " + (activeProfile([p])?.host ?? p.url),
      ])}
      onChange={select}
    />
  )
}

export function QuickProfile({
  profiles,
  kind,
  manage,
}: Profiles & { manage?: () => void }) {
  const t = useText()
  const [pending, setPending] = useState(false)
  function select(id: string) {
    if (profiles[0]?.id === id || pending) return
    setPending(true)
    void call("select_profile", { kind, id })
      .then((prefs) => client.setQueryData(["settings"], prefs))
      .catch(report)
      .finally(() => setPending(false))
  }
  if (manage) {
    const destination = activeProfile(profiles)
    if (!destination)
      return (
        <button type="button" className="link setupModel" onClick={manage}>
          {t("Set up language model", "配置语言模型")}
        </button>
      )
    const { profile } = destination
    return (
      <fieldset className="chatProfile" disabled={pending}>
        <Menu
          label={profile.model}
          icon={
            <>
              <span>{profile.model}</span>
              <ChevronDown />
            </>
          }
        >
          {profiles.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={item.id === profile.id}
              title={item.url}
              onClick={() => select(item.id)}
            >
              <span>
                {item.name}
                <small>
                  {item.model} · {activeProfile([item])?.host ?? item.url}
                </small>
              </span>
              {item.id === profile.id && <Check />}
            </button>
          ))}
          <button type="button" onClick={manage}>
            <Settings2 />
            {t("Manage profiles", "管理配置")}
          </button>
        </Menu>
      </fieldset>
    )
  }
  if (profiles.length < 2) return null
  return (
    <fieldset
      className="quickProfile"
      disabled={pending}
      onClick={(e) => e.stopPropagation()}
    >
      <ProfileSelect kind={kind} profiles={profiles} select={select} />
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
                "AI notes send your template, writing preferences and transcript to the active model. Long recordings are reviewed in batches. Suggesting a title sends transcript excerpts.",
                "生成 AI 笔记时，会将模板、写作偏好和转写文本发送给当前模型。长录音会分批处理。建议标题时会发送转写片段。",
              )}
            </p>
            <p>
              {t(
                "Chat starts with a compact local memory of each recording. It sends your question, relevant exchanges from this chat, and selected passages within the same scope. Mentions prioritize saved notes. Targeting a draft includes its text. The model can search and read passages. If those don’t answer your question, Finch asks before checking all selected sources. Detailed reviews, decisions, action items and formal summaries can send all selected content in batches. Spelling checks can include transcript excerpts or the whole transcript and matching vocabulary. Find variants works offline. Switching providers sends future requests to the new provider.",
                "Finch 优先使用录音的本地记忆，发送问题、当前对话中相同范围内的相关历史和所选片段。@ 引用的已保存笔记优先读取。指定草稿也会发送其内容。模型可搜索和读取相关片段。如果仍无法回答，Finch 会在检查全部已选来源前征求你的同意。深入查看、梳理决策和待办事项或生成正式摘要时，可能分批发送所选范围内的全部内容。拼写检查可能会发送部分或全部转写和匹配的词条。Find variants 可离线使用。切换服务后，后续请求将发送给新服务。",
              )}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function normalizedBaseUrl(url: string) {
  return url.trim().replace(/\/+$/, "")
}

function httpWarning(base: string, t: ReturnType<typeof useText>) {
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return ""
  }
  if (
    url.protocol !== "http:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    return ""
  return t(
    `HTTP sends your data and any API key to ${url.host} without encryption. Use HTTP only on a trusted network.`,
    `HTTP 会将数据和 API key 以明文发送至 ${url.host}。请仅在可信网络上继续。`,
  )
}

export function Connection({
  kind,
  profiles,
  vocabulary,
  ref,
  lock,
}: Profiles & {
  vocabulary: { term: string }[]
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
    text: string
    test?: "failure" | "certificate"
  }>()
  const original = profiles.find((p) => p.id === draft.id)
  const editing = !!original
  const title = speech
    ? t("Speech models", "语音模型")
    : t("Language models", "语言模型")
  const baseUrl = normalizedBaseUrl(draft.url)
  const changedUrl = original?.url !== baseUrl
  const transportWarning =
    original && normalizedBaseUrl(original.url) === baseUrl
      ? ""
      : httpWarning(baseUrl, t)
  const notification = useRef<string | number>(undefined)
  const dismissTest = () => {
    if (notification.current !== undefined) {
      toast.dismiss(notification.current)
      notification.current = undefined
    }
  }
  useEffect(() => dismissTest, [])
  const clear = () => {
    show(undefined)
    dismissTest()
  }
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
      ...(patch.url !== undefined &&
        normalizedBaseUrl(patch.url) !== baseUrl && {
          speech_hints: [],
          note_vocabulary: false,
        }),
      ...(changedModel && {
        model_context_limit: null,
        model_output_limit: null,
      }),
    })
    setKey(value)
  }
  const saved = original ?? blank
  const invalidLimit =
    customTokens !== null &&
    (!/^\d+$/.test(customTokens) ||
      Number(customTokens) < 1 ||
      Number(customTokens) > 4294967295)
  const dirty =
    key !== null ||
    invalidLimit ||
    draft.thinking_effort !== saved.thinking_effort ||
    draft.context_window !== saved.context_window ||
    draft.model_context_limit !== saved.model_context_limit ||
    draft.model_output_limit !== saved.model_output_limit ||
    draft.max_output_tokens !== saved.max_output_tokens ||
    draft.spelling_timeout_minutes !== saved.spelling_timeout_minutes ||
    JSON.stringify(draft.speech_hints ?? []) !==
      JSON.stringify(saved.speech_hints ?? []) ||
    !!draft.note_vocabulary !== !!saved.note_vocabulary ||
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
    if ((testing || action === "save") && invalidLimit) return false
    const started = performance.now()
    function finishTest(
      status: TestResult["status"],
      context?: number | null,
      output?: number | null,
    ) {
      const result: TestResult = {
        status,
        context,
        output,
        ms: Math.round(performance.now() - started),
        at: Date.now(),
      }
      recordTest(result)
      const testToast = { id: notification.current, toasterId }
      if (status === "success")
        toast.success(
          t("Connected successfully", "连接成功") + ` · ${result.ms} ms`,
          testToast,
        )
      else toast.error(t("Connection test failed", "连接测试失败"), testToast)
      if (editing && !dirty && action !== "continue")
        client.setQueryData(["last-test", kind, draft.id], result)
    }
    run(testing ? "test" : action)
    lock(true)
    show(undefined)
    try {
      if (testing) {
        notification.current = toast.loading(
          t("Testing connection…", "正在测试连接…"),
          { id: notification.current, toasterId },
        )
        const config =
          action === "continue"
            ? { ...draft, unverified_tls_url: baseUrl }
            : draft
        if (action === "continue") set(config)
        const { warning, context_limit, output_limit } = await call(
          "test_config",
          {
            kind,
            config,
            key,
          },
        )
        if (!speech && !warning && (context_limit || output_limit)) {
          const sizes = availableWindows(
            context_limit ?? config.model_context_limit,
          )
          set({
            ...config,
            model_context_limit: context_limit ?? config.model_context_limit,
            model_output_limit: output_limit ?? config.model_output_limit,
            context_window:
              config.context_window === "auto" ||
              sizes.includes(config.context_window)
                ? config.context_window
                : sizes[sizes.length - 1],
          })
        }
        if (warning) {
          // The inline notice owns this decision. Clear any stale test result.
          dismissTest()
          recordTest(undefined)
          if (editing && !dirty)
            client.removeQueries({ queryKey: ["last-test", kind, draft.id] })
          show({ text: warning, test: "certificate" })
        } else {
          finishTest("success", context_limit, output_limit)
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
      if (testing) finishTest("failure")
      show({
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
                          · {contextLabel(profile, t)} {t("context", "上下文")}
                          {" · "}
                          {profile.max_output_tokens
                            ? Math.min(
                                profile.max_output_tokens,
                                profile.model_output_limit ?? Infinity,
                              ).toLocaleString()
                            : autoLabel(profile.model_output_limit, t)}{" "}
                          {t("max output", "最大输出")}
                        </>
                      )}
                      {speech &&
                        (profile.mode === "fast"
                          ? " · " + labels.fast
                          : " · " + labels.precise)}
                    </span>
                    <span title={profile.url}>{profile.url}</span>
                    <LastTest
                      result={client.getQueryData<TestResult>([
                        "last-test",
                        kind,
                        profile.id,
                      ])}
                    />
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
                      speech_hints: [],
                      note_vocabulary: false,
                      name,
                      id: "",
                      keyed: false,
                      credential: null,
                      unverified_tls_url: null,
                      model_context_limit: null,
                      model_output_limit: null,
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
        {message && (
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
            placeholder={
              speech
                ? t("e.g. Local Whisper", "例如，本地 Whisper")
                : t("e.g. Work GPT", "例如，工作用 GPT")
            }
            maxLength={80}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        {!speech && (
          <Picker
            label={labels.apiFormat}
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
      {speech && <h3>{t("Transcription", "转写")}</h3>}
      <div className="row profileIdentity">
        <label>
          {labels.modelId}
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
      {speech && (
        <>
          <div className="row">
            <Picker<Config["mode"]>
              label={t("Processing mode", "处理模式")}
              showLabel
              value={draft.mode}
              onChange={(mode) => update({ mode })}
              options={[
                ["fast", labels.fast],
                ["precise", labels.precise],
              ]}
            />
          </div>
          <p>
            {draft.mode === "fast"
              ? t(
                  "Preview text while speakers are identified. Speaker timing may be approximate.",
                  "区分说话人的同时预览文字。发言时间可能存在偏差。",
                )
              : t(
                  "With speaker separation on, transcribe each turn separately. This can take longer and increase API usage.",
                  "启用说话人区分后逐段转写，可能耗时更长并增加 API 用量。",
                )}
          </p>
        </>
      )}
      {speech ? (
        <SpeechHints
          vocabulary={vocabulary}
          selected={draft.speech_hints ?? []}
          change={(speech_hints) => update({ speech_hints })}
        />
      ) : (
        <label className="check">
          <input
            type="checkbox"
            checked={!!draft.note_vocabulary}
            onChange={(e) => update({ note_vocabulary: e.target.checked })}
          />
          {t(
            "Send matching vocabulary when generating notes",
            "生成笔记时发送匹配的词汇",
          )}
        </label>
      )}
      <h3>{t("Connection", "连接")}</h3>
      <label>
        {labels.baseUrl}
        <input
          value={draft.url}
          type="url"
          aria-describedby={transportWarning ? "httpWarning" : undefined}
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
      {transportWarning && (
        <small className="danger" id="httpWarning">
          {transportWarning}
        </small>
      )}
      {draft.unverified_tls_url && (
        <div className="row">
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
          {labels.apiKey}
          <input
            type={revealed ? "text" : "password"}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            value={key ?? ""}
            aria-describedby="keyStatus"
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
      <small id="keyStatus" role="status">
        {key
          ? original?.keyed
            ? t("Saving replaces the stored key.", "保存后将替换已存储的密钥。")
            : t("Saving stores this key securely.", "保存后将安全存储此密钥。")
          : original?.keyed
            ? key === ""
              ? t("Saving removes the stored key.", "保存后将移除密钥。")
              : changedUrl
                ? t(
                    "Endpoint changed. Enter a new key.",
                    "地址已更改，请输入新密钥。",
                  )
                : t(
                    "Key saved securely. Type a new key to replace it.",
                    "密钥已安全存储。输入新密钥即可替换。",
                  )
            : t(
                "Leave blank if this service needs no key.",
                "服务无需密钥时可留空。",
              )}
      </small>
      <small>
        {speech
          ? t("Test sends a short sample clip.", "测试使用内置音频片段。")
          : t("Test sends a short prompt.", "测试使用简短提示词。")}{" "}
        {t("API usage may incur charges.", "可能产生 API 费用。")}
      </small>
      <PrivacyNotice kind={kind} />
      {speech ? (
        <details className="modelAdvanced">
          <summary>{t("Advanced settings", "高级设置")}</summary>
          <Picker
            label={labels.responseFormat}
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
        </details>
      ) : (
        <details className="modelAdvanced">
          <summary>
            {t("Advanced settings", "高级设置")}
            {invalidLimit && (
              <small className="danger">
                {t("Check output limit", "请检查输出上限")}
              </small>
            )}
          </summary>
          <div className="stack">
            <div className="row profileIdentity">
              <Picker<Config["context_window"]>
                label={labels.contextWindow}
                title={
                  draft.context_window === "auto" && !draft.model_context_limit
                    ? t(
                        "Unknown context limit. Notes use 32,768 tokens and Chat uses 262,144.",
                        "无法检测上下文上限时，笔记按 32,768 个令牌估算，对话按 262,144 个令牌估算。",
                      )
                    : undefined
                }
                showLabel
                value={draft.context_window}
                options={[
                  ["auto", autoLabel(draft.model_context_limit, t)],
                  ...availableWindows(draft.model_context_limit).map(
                    (size) =>
                      [
                        size,
                        contextLabel({ ...draft, context_window: size }, t),
                      ] as const,
                  ),
                ]}
                onChange={(context_window) => update({ context_window })}
              />
              <Picker
                label={labels.maxOutput}
                title={
                  draft.max_output_tokens === null && !draft.model_output_limit
                    ? draft.protocol === "anthropic"
                      ? t(
                          "If the limit is unknown, Finch requests up to 8,192 tokens.",
                          "若无法检测输出上限，Finch 最多请求 8,192 个令牌。",
                        )
                      : t(
                          "If the limit is unknown, Finch uses 8,192 tokens for notes, planning and reviews. Chat final replies use the server default.",
                          "若无法检测输出上限，笔记、来源选择和分批阅读默认使用 8,192 个令牌，对话最终回复由服务商决定。",
                        )
                    : undefined
                }
                showLabel
                value={
                  customTokens !== null
                    ? "custom"
                    : String(draft.max_output_tokens ?? "auto")
                }
                options={[
                  ["auto", autoLabel(draft.model_output_limit, t)],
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
            ) : (
              <small>
                {t(
                  "Auto uses the model’s limits. Input and reply share the context window.",
                  "自动模式采用模型上限。输入和回复共用上下文窗口。",
                )}{" "}
                {((draft.context_window === "auto" &&
                  !draft.model_context_limit) ||
                  (draft.max_output_tokens === null &&
                    !draft.model_output_limit)) &&
                  t(
                    "Finch checks on first use or when you test the connection.",
                    "首次使用或测试连接时自动检测。",
                  )}
                {draft.model_output_limit &&
                draft.max_output_tokens &&
                draft.max_output_tokens > draft.model_output_limit
                  ? t(
                      ` Output is capped at ${draft.model_output_limit.toLocaleString()} tokens by the model.`,
                      ` 模型输出上限为 ${draft.model_output_limit.toLocaleString()} 个令牌。`,
                    )
                  : null}
                {(draft.context_window !== "auto" ||
                  draft.max_output_tokens !== null ||
                  draft.spelling_timeout_minutes != null ||
                  draft.thinking_effort !== "auto") && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setCustomTokens(null)
                        update({
                          context_window: "auto",
                          max_output_tokens: null,
                          spelling_timeout_minutes: null,
                          thinking_effort: "auto",
                        })
                      }}
                    >
                      {t("Reset to Auto", "恢复自动设置")}
                    </button>
                  </>
                )}
              </small>
            )}

            <Picker<Config["thinking_effort"]>
              label={labels.thinking}
              showLabel
              value={draft.thinking_effort}
              onChange={(thinking_effort) => update({ thinking_effort })}
              options={[
                ["auto", t("Auto", "自动")],
                ["low", t("Low", "低")],
                ["medium", t("Medium", "中")],
                ["high", t("High", "高")],
              ]}
            />
            <small>
              {t(
                "Auto uses the model default for final replies and lower effort for internal steps like extraction and source selection when supported.",
                "自动模式在最终回复时采用模型默认设置，在支持的服务端对提取、合并和来源选择等内部步骤自动降低 Thinking effort。",
              )}
            </small>
            <Picker
              label={t(...labels.spellingTimeout)}
              showLabel
              value={String(draft.spelling_timeout_minutes ?? 3)}
              onChange={(choice) =>
                update({
                  spelling_timeout_minutes:
                    choice === "3" ? null : Number(choice),
                })
              }
              options={[
                ["1", t("1 minute", "1 分钟")],
                ["2", t("2 minutes", "2 分钟")],
                ["3", t("3 minutes (default)", "3 分钟（默认）")],
                ["5", t("5 minutes", "5 分钟")],
                ["10", t("10 minutes", "10 分钟")],
              ]}
            />
            <small>
              {t(
                "Finch asks whether to continue only after this long without new model output or match results.",
                "仅当模型在这段时间内没有新输出，也没有新的匹配结果时，Finch 才会询问是否继续检查。",
              )}
            </small>
          </div>
        </details>
      )}
      <div className="profileActions">
        {message?.test ? (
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
          message && (
            <span role="alert" className="danger">
              {providerMessage(message.text, t)}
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
          <div className="testControl">
            {busy !== "test" && <LastTest result={tested} inline />}
            <button disabled={invalidLimit} onClick={() => void submit("test")}>
              {busy === "test"
                ? t("Testing…", "测试中…")
                : t("Test connection", "测试连接")}
            </button>
          </div>
          <button onClick={() => void back()}>{t("Cancel", "取消")}</button>
          <button
            className="primary"
            disabled={invalidLimit}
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

function SpeechHints({
  vocabulary,
  selected,
  change,
}: {
  vocabulary: { term: string }[]
  selected: string[]
  change: (terms: string[]) => void
}) {
  const t = useText()
  const [query, search] = useState("")
  const count = useQuery({
    queryKey: ["hint-count", selected],
    queryFn: () => call("hint_tokens", { terms: selected }),
    enabled: selected.length > 0,
    staleTime: Infinity,
  })
  const results = vocabulary
    .filter(
      ({ term }) =>
        !selected.includes(term) &&
        term.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .slice(0, 30)
  return (
    <details className="hintList">
      <summary>
        {t(...labels.hints)} · {selected.length}/20{" "}
        {selected.length > 0 && count.data !== undefined && (
          <span className={count.data > 200 ? "danger" : ""}>
            {" "}
            · {count.data}/200 tokens
          </span>
        )}
      </summary>
      <small>
        {t(
          "Send selected spellings with each audio request. Choose up to 200 tokens for models that support prompts.",
          "将选中的拼写随每次音频请求发送。仅适用于支持提示的模型，最多 200 个 token。",
        )}
      </small>
      <div className="hintTerms">
        {selected.map((s) => (
          <button
            key={s}
            onClick={() => change(selected.filter((v) => v !== s))}
          >
            {s} ×
          </button>
        ))}
      </div>
      {vocabulary.length ? (
        <>
          <label>
            {t("Search vocabulary", "搜索词汇表")}
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="hintTerms">
            {results.map(({ term }) => (
              <button
                key={term}
                disabled={selected.length >= 20}
                onClick={() => {
                  change([...selected, term])
                  search("")
                }}
              >
                + {term}
              </button>
            ))}
          </div>
        </>
      ) : (
        <small>
          {t(
            "Add terms in Settings → Vocabulary.",
            "请前往设置 → 词汇表添加词条。",
          )}
        </small>
      )}
      {selected.length > 0 && (count.data ?? 0) > 200 && (
        <p className="danger">
          {t(
            "Over 200 tokens. Remove a term first.",
            "超过 200 个 token，请先移除词条。",
          )}
        </p>
      )}
    </details>
  )
}
