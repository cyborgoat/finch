import { useContext, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowUpRight,
  BookOpen,
  Bug,
  Check,
  CodeXml,
  Copy,
  Download,
  History,
  RefreshCw,
} from "lucide-react"
import { version } from "../../package.json"
import { call, Locale, mac, useText } from "./api"

export function About() {
  const t = useText()
  const language = useContext(Locale)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  const update = useQuery({
    queryKey: ["check-for-updates"],
    queryFn: () => call("check_for_updates"),
    enabled: false,
  })
  const showDownloads = !update.isFetching && update.isSuccess && !!update.data
  const downloadPage = t(
    "https://finch.x21labs.com/#download",
    "https://finch.x21labs.com/zh-CN#download",
  )
  const links = [
    ["releases", History, t("GitHub releases", "GitHub 发布版本")],
    ["docs", BookOpen, t("Documentation", "使用文档")],
    ["source", CodeXml, t("Source code", "源代码")],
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
    destination:
      | (typeof links)[number][0]
      | (typeof licenses)[number][0]
      | "downloads"
      | "organization"
      | "author",
  ) {
    setError("")
    try {
      await call("open_destination", { destination, language })
    } catch {
      setError(
        destination === "downloads" && update.isError
          ? t(
              "Copy the download link above into your browser.",
              "请复制上方的下载链接并在浏览器中打开。",
            )
          : destination === "downloads"
            ? t(
                `Open ${downloadPage} in your browser.`,
                `请在浏览器中打开 ${downloadPage}。`,
              )
            : t("Couldn’t open the link. Try again.", "无法打开链接，请重试。"),
      )
    }
  }
  return (
    <div className="stack aboutFinch">
      <header>
        <img src="/finch.svg" width={84} height={84} alt="" />
        <h3>Finch</h3>
        <p>
          {t("Version", "版本")} {version}
        </p>
        <div className="aboutActions">
          <button
            className={showDownloads ? "" : "primary"}
            disabled={update.isFetching}
            onClick={() => {
              setError("")
              void update.refetch()
            }}
          >
            <RefreshCw className={update.isFetching ? "spin" : ""} />
            {update.isFetching
              ? t("Checking…", "正在检查…")
              : t("Check for updates", "检查更新")}
          </button>
          {showDownloads && (
            <button className="primary" onClick={() => void open("downloads")}>
              <Download />
              {t("View downloads", "查看下载")}
            </button>
          )}
        </div>
        {!update.isFetching && update.isError && (
          <p role="alert" className="danger">
            {t(
              "Couldn’t check for updates. Try again or download Finch manually.",
              "无法检查更新，请重试或手动下载 Finch。",
            )}
            <br />
            <button
              className="link manualDownload"
              onClick={() => void open("downloads")}
            >
              {downloadPage}
              <ArrowUpRight />
            </button>
          </p>
        )}
        {!update.isFetching && update.isSuccess && (
          <p role="status" className="success">
            {update.data
              ? t(
                  `Finch ${update.data} is available. Choose your installer on the downloads page.`,
                  `Finch ${update.data} 已发布，请在下载页面选择安装包。`,
                )
              : t("Finch is up to date.", "Finch 已是最新版本。")}
          </p>
        )}
      </header>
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
                  "Select the diagnostics to copy them manually.",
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
      <div className="aboutCredit">
        © {new Date().getFullYear()}
        <button className="link" onClick={() => void open("organization")}>
          x21labs
        </button>
        ·
        <button className="link" onClick={() => void open("author")}>
          @cyborgoat
        </button>
      </div>
    </div>
  )
}
