import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { FolderOpen, RotateCcw } from "lucide-react"
import { call, clock, useText } from "./api"

export function useDataFolder() {
  return useQuery({
    queryKey: ["data-folder"],
    queryFn: () => call("data_folder"),
    staleTime: Infinity,
  })
}

const messages: Record<string, string> = {
  "Choose an empty folder or an existing Finch library.":
    "请选择空文件夹或已有的 Finch 录音库。",
  "Choose a library without linked database or media folders.":
    "请选择数据库和媒体文件夹均未使用符号链接的录音库。",
  "This database is not a Finch library.": "该数据库不是 Finch 录音库。",
  "The data folder is unavailable. Reconnect the drive and retry.":
    "数据文件夹不可用，请重新连接存储设备后重试。",
  "The selected library is missing. Reconnect the drive and retry.":
    "找不到所选录音库，请重新连接存储设备后重试。",
  "This library is already open.": "已在使用此录音库。",
  "This library is open in another Finch window.":
    "另一个 Finch 窗口正在使用此录音库。",
  "Finish recording and active requests before switching libraries.":
    "切换录音库前，请先结束录音和正在处理的请求。",
}

export function FolderSettings({
  blocked,
  lock,
}: {
  blocked?: boolean
  lock?: (busy: boolean) => void
}) {
  const t = useText()
  const { data: folder } = useDataFolder()
  const stats = useQuery({
    queryKey: ["storage-info"],
    queryFn: () => call("storage_info"),
    refetchOnWindowFocus: true,
  })
  const { data: recordings } = useQuery({
    queryKey: ["library"],
    queryFn: () => call("library"),
    enabled: !!folder && !folder.error,
    staleTime: Infinity,
  })
  const seconds = recordings?.reduce(
    (total, item) => total + item.audio.duration,
    0,
  )
  const bytes = stats.data?.bytes
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!folder) return null
  const { path, default_path, error: startupError } = folder
  const isDefault = path === default_path

  async function choose(destination?: string) {
    setBusy(true)
    lock?.(true)
    setError("")
    try {
      const next = destination ?? (await call("pick_data_folder"))
      if (!next) return
      if (next === path && !startupError) return
      if (
        next !== path &&
        !(await confirm(
          t(
            "Finch will restart with this separate library. Your current files stay where they are. Unsent chat drafts will be lost.",
            "Finch 将重启并打开独立的录音库。当前文件会留在原处，未发送的对话草稿将丢失。",
          ) +
            "\n\n" +
            next,
          {
            title: t("Switch libraries?", "切换录音库？"),
            okLabel: t("Switch and restart", "切换并重启"),
            cancelLabel: t("Cancel", "取消"),
          },
        ))
      )
        return
      await call("switch_data_folder", { path: next, create: !destination })
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
      lock?.(false)
    }
  }

  const failure = error || startupError
  return (
    <div className="stack folderSettings">
      {startupError && (
        <h1>{t("Can’t open your library", "无法打开录音库")}</h1>
      )}
      <div className="folderPath">
        <FolderOpen aria-hidden />
        <div>
          <strong>
            {isDefault
              ? t("Default data folder", "默认数据文件夹")
              : t("Data folder", "数据文件夹")}
          </strong>
          <p>{path}</p>
          {!startupError && recordings && seconds !== undefined && (
            <small>
              {t(
                recordings.length === 1
                  ? "1 recording"
                  : `${recordings.length} recordings`,
                `${recordings.length} 条录音`,
              )}
              {" · "}
              {clock(seconds)}
              {bytes != null &&
                " · " +
                  (bytes >= 1e9
                    ? (bytes / 1e9).toFixed(2) + " GB"
                    : (bytes / 1e6).toFixed(1) + " MB")}
            </small>
          )}
        </div>
        {!startupError && (
          <button
            onClick={() =>
              void call("open_destination", { destination: "folder" }).catch(
                (e) => setError(String(e)),
              )
            }
          >
            {t("Open folder", "打开文件夹")}
          </button>
        )}
      </div>
      <p>
        {t(
          "Choose an empty folder or a trusted Finch library. Switching restarts Finch and leaves all files in place.",
          "请选择空文件夹或可信的 Finch 录音库。切换时 Finch 将重启，文件保留在原处。",
        )}
      </p>
      {blocked && (
        <p role="status">
          {t(
            "Finish recording or processing and save or discard pending edits before switching.",
            "请先结束录音或处理任务，并保存或放弃未保存的更改。",
          )}
        </p>
      )}
      {failure && (
        <p className="danger" role="alert">
          {t(failure, messages[failure] ?? failure)}
        </p>
      )}
      <div className="folderActions">
        {startupError && (
          <button disabled={busy} onClick={() => void choose(path)}>
            <RotateCcw />
            {t("Retry", "重试")}
          </button>
        )}
        <button
          className="primary"
          disabled={busy || blocked}
          onClick={() => void choose()}
        >
          <FolderOpen />
          {t("Choose folder…", "选择文件夹…")}
        </button>
        {!isDefault && (
          <button
            disabled={busy || blocked}
            title={default_path}
            onClick={() => void choose(default_path)}
          >
            {t("Use default folder", "使用默认文件夹")}
          </button>
        )}
      </div>
      {stats.data && stats.data.recent.length > 0 && (
        <div className="recentLibraries">
          <h3>{t("Recent libraries", "最近使用的录音库")}</h3>
          {stats.data.recent.map(([location, available]) => (
            <div key={location}>
              <div>
                <strong>{location.split(/[\\/]/).pop()}</strong>
                <p title={location}>{location}</p>
              </div>
              {available ? (
                <button
                  disabled={busy || blocked}
                  onClick={() => void choose(location)}
                >
                  {t("Switch", "切换")}
                </button>
              ) : (
                <small>{t("Unavailable", "不可用")}</small>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
