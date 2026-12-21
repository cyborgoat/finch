import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowUpRight,
  BookOpen,
  Bug,
  Check,
  Copy,
  History,
  RefreshCw,
} from "lucide-react"
import { version } from "../../package.json"
import { call, mac, useText } from "./api"

export function About() {
  const t = useText()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  const latest = useQuery({
    queryKey: ["latest-version"],
    queryFn: () => call("latest_version"),
    enabled: false,
  })
  const links = [
    ["releases", History, t("Release notes and downloads", "更新日志与下载")],
    ["docs", BookOpen, t("Documentation", "使用文档")],
    ["issues", Bug, t("Report an issue", "报告问题")],
  ] as const
  const licenses = [
    ["license", "Finch"],
    ["ffmpeg", "FFmpeg"],
    ["sherpa", "sherpa-onnx"],
  ] as const
  const diagnostics = [
    "Finch " + version,
    mac ? "macOS" : "Windows",
    document.documentElement.lang,
    document.documentElement.classList.contains("dark") ? "Dark" : "Light",
    window.innerWidth + " × " + window.innerHeight,
  ].join(" · ")
  async function open(
    destination: (typeof links)[number][0] | (typeof licenses)[number][0],
  ) {
    setError("")
    try {
      await call("open_destination", { destination })
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="stack aboutFinch">
      <header>
        <img src="/finch.svg" width={52} height={52} alt="" />
        <div>
          <h3>Finch</h3>
          <p>v{version}</p>
        </div>
        <button
          disabled={latest.isFetching}
          onClick={() => void latest.refetch()}
        >
          <RefreshCw className={latest.isFetching ? "spin" : ""} />
          {latest.isFetching
            ? t("Checking…", "正在检查…")
            : t("Check for updates", "检查更新")}
        </button>
      </header>
      {!latest.isFetching &&
        (latest.isError ? (
          <p role="alert" className="danger">
            {t(
              "Couldn’t check for updates. Open release notes to check manually.",
              "无法检查更新，请打开更新日志手动查看。",
            )}
          </p>
        ) : (
          latest.data && (
            <p role="status" className="success">
              {latest.data.localeCompare(version, "en", { numeric: true }) > 0
                ? t(
                    `Finch ${latest.data} is available. See downloads below.`,
                    `Finch ${latest.data} 已发布，请在下方下载。`,
                  )
                : t("Finch is up to date.", "Finch 已是最新版本。")}
            </p>
          )
        ))}
      <div className="aboutLinks">
        {links.map(([destination, Icon, label]) => (
          <button key={destination} onClick={() => void open(destination)}>
            <Icon />
            {label}
            <ArrowUpRight />
          </button>
        ))}
      </div>
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      <div className="diagnostics">
        <button
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(diagnostics)
              setCopied(true)
            } catch {
              setError(
                t(
                  "Select the diagnostics below to copy manually.",
                  "请手动选择并复制下方诊断信息。",
                ),
              )
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied
            ? t("Copied", "已复制")
            : t("Copy diagnostics", "复制诊断信息")}
        </button>
        <p>{diagnostics}</p>
      </div>
      <div className="licenses">
        {t("Licenses", "开源许可")}
        {licenses.map(([id, label]) => (
          <button className="link" key={id} onClick={() => void open(id)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
