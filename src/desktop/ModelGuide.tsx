import { useState } from "react"
import { createPortal } from "react-dom"
import { CircleQuestionMark } from "lucide-react"
import { type Category, type Config, useText } from "./api"
import { Modal, Picker } from "./controls"

type Example = Pick<Config, "name" | "url" | "model" | "protocol">

export function ModelGuide({
  kind,
  onUse,
}: {
  kind: Category
  onUse?: (example: Example) => void
}) {
  const t = useText()
  const [open, setOpen] = useState(false)
  const [provider, select] = useState("ollama")
  const speech = kind === "speech"
  const local = provider === "ollama"
  const custom = provider === "custom"
  const anthropic = provider === "anthropic"
  const examples: Record<string, Example> = {
    ollama: {
      name: "Ollama",
      url: "http://127.0.0.1:11434/v1",
      model: speech ? "frozenlab/qwen3-asr:0.6b" : "qwen2.5:7b",
      protocol: "openai",
    },
    openai: {
      name: "OpenAI",
      url: "https://api.openai.com/v1",
      model: speech ? "whisper-1" : "gpt-4.1-mini",
      protocol: "openai",
    },
    openrouter: {
      name: "OpenRouter",
      url: "https://openrouter.ai/api/v1",
      model: speech ? "qwen/qwen3-asr-1.7b" : "",
      protocol: "openai",
    },
    anthropic: {
      name: "Anthropic",
      url: "https://api.anthropic.com",
      model: "claude-sonnet-4-6",
      protocol: "anthropic",
    },
  }
  const example = examples[provider]
  const route = speech
    ? "/audio/transcriptions"
    : anthropic
      ? "/v1/messages"
      : "/chat/completions"
  const close = () => setOpen(false)
  return (
    <>
      <button
        className="link"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <CircleQuestionMark aria-hidden />
        {t("Setup guide", "配置指南")}
      </button>
      {open &&
        createPortal(
          <Modal
            title={
              speech
                ? t("Set up a speech model", "配置语音识别模型")
                : t("Set up a language model", "配置语言模型")
            }
            close={close}
          >
            <div className="stack modelGuide">
              <p>
                {speech
                  ? t(
                      "Automatic speech recognition (ASR) turns audio into text. Choose a speech model that accepts WAV uploads.",
                      "自动语音识别（ASR）将音频转为文字。请选择支持上传 WAV 音频的语音识别模型。",
                    )
                  : t(
                      "A large language model (LLM) generates notes and answers questions in Chat. You can use a separate service for speech recognition.",
                      "大语言模型（LLM）可生成笔记并回答有关录音的问题。语音识别可使用另一项服务。",
                    )}
              </p>
              <Picker
                label={t("Service", "服务")}
                showLabel
                value={provider}
                onChange={select}
                options={[
                  ["ollama", t("Ollama on this computer", "本机 Ollama")],
                  ["openai", "OpenAI"],
                  ["openrouter", "OpenRouter"],
                  ...(!speech ? [["anthropic", "Anthropic"] as const] : []),
                  [
                    "custom",
                    t("Self-hosted or compatible API", "自托管或兼容的 API"),
                  ],
                ]}
              />
              {local ? (
                <div>
                  <p>
                    {t(
                      "Install and open Ollama. To download this example, run the command in Terminal or PowerShell.",
                      "安装并打开 Ollama。在终端或 PowerShell 中运行以下命令，下载示例模型。",
                    )}
                  </p>
                  <code>ollama pull {example.model}</code>
                </div>
              ) : custom ? (
                <p>
                  {speech
                    ? t(
                        "Ask your server administrator for the base URL, model ID and any required key. The server must accept multipart WAV uploads at the transcription endpoint.",
                        "向服务管理员获取接口地址、模型 ID 和所需密钥。转写接口须支持以 multipart 表单上传 WAV 文件。",
                      )
                    : t(
                        "Use the base URL, model ID and key from your server administrator. For the default format, the server must support OpenAI Chat Completions with streaming.",
                        "请向服务管理员获取接口地址、模型 ID 和密钥。默认格式要求服务支持 OpenAI Chat Completions 流式输出。",
                      )}
                </p>
              ) : (
                <p>
                  {t(
                    `Create an API key with ${example.name}. Check which models your account can access and review pricing before testing.`,
                    `在 ${example.name} 创建 API 密钥。测试前请确认账户可用的模型和费用。`,
                  )}
                </p>
              )}
              <dl>
                <dt>{t("Base URL", "接口地址")}</dt>
                <dd>
                  {example?.url ??
                    t("Your server’s API base URL", "服务提供的 API 基础地址")}
                </dd>
                <dt>{t("Model ID", "模型 ID")}</dt>
                <dd>
                  {example?.model ||
                    t("Exact ID from your provider", "服务提供的完整模型 ID")}
                </dd>
                <dt>{t("API key", "API 密钥")}</dt>
                <dd>
                  {local
                    ? t("Leave blank", "留空")
                    : custom
                      ? t("If required by your server", "按服务要求填写")
                      : t("Your provider’s key", "服务商提供的密钥")}
                </dd>
                <dt>
                  {speech
                    ? t("Response format", "响应格式")
                    : t("API format", "API 格式")}
                </dt>
                <dd>
                  {speech
                    ? t("Model default", "模型默认")
                    : anthropic
                      ? "Anthropic Messages"
                      : "OpenAI Chat Completions"}
                </dd>
              </dl>
              <p>
                {t(
                  `Finch adds ${route} to the base URL. `,
                  `Finch 会自动在接口地址后添加 ${route}。`,
                )}
                {local &&
                  t(
                    "For offline use, choose a downloaded model from ollama list. ",
                    "如需离线使用，请从 ollama list 中选择已下载的本地模型。",
                  )}
                {anthropic &&
                  t(
                    "Select Anthropic Messages under Advanced → API format. ",
                    "在「高级 → API 格式」中选择 Anthropic Messages。",
                  )}
                {t(
                  "Give the profile a unique name, test the connection, then save it.",
                  "为配置填写唯一名称，测试连接后再保存。",
                )}
              </p>
              {onUse && example && (
                <footer>
                  <button
                    className="primary"
                    onClick={() => {
                      close()
                      onUse(example)
                    }}
                  >
                    {t("Fill new profile", "填入新配置")}
                  </button>
                </footer>
              )}
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
