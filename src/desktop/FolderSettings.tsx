import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { createPortal } from "react-dom"
import { Modal } from "./controls"
import { Progress } from "./Progress"
import { FolderOpen, RotateCcw } from "lucide-react"
import {
  call,
  clock,
  useText,
  type FolderDestination,
  type FolderMode,
} from "./api"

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
  "Cannot migrate a linked or invalid recording.":
    "无法迁移链接或无效的录音文件。",
  "Recording changed during migration. Try again.":
    "迁移时录音发生了变化，请重试。",
  "Could not verify the copied library.": "无法验证复制的录音库。",
  "Choose a folder outside the current audio and staging folders.":
    "请选择当前录音和临时文件目录之外的文件夹。",
  "The current library is unavailable.": "当前录音库不可用。",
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
  const [destination, setDestination] = useState<FolderDestination>()
  const [mode, setMode] = useState<FolderMode>()
  const [error, setError] = useState("")
  if (!folder) return null
  const { path, default_path, error: startupError } = folder
  const isDefault = path === default_path

  function loading(value: boolean) {
    setBusy(value)
    lock?.(value)
  }
  async function choose(location?: string) {
    loading(true)
    setError("")
    try {
      const next = location
        ? { path: location, existing: true }
        : await call("pick_data_folder")
      if (!next) return
      if (next.path === path) {
        if (startupError)
          await call("switch_data_folder", { path, mode: "open" })
        return
      }
      setMode(next.existing ? "open" : startupError ? "fresh" : undefined)
      setDestination(next)
    } catch (e) {
      setError(String(e))
    } finally {
      loading(false)
    }
  }

  function cancel() {
    if (busy) return
    setDestination(undefined)
    setError("")
  }

  async function apply() {
    if (!destination || !mode || busy || blocked) return
    loading(true)
    setError("")
    try {
      await call("switch_data_folder", { path: destination.path, mode })
    } catch (e) {
      setError(String(e))
      loading(false)
    }
  }

  const failure = error || startupError
  return (
    <div className="stack folderSettings">
      {destination &&
        createPortal(
          <Modal
            title={
              destination.existing
                ? t("Switch libraries?", "切换录音库？")
                : t("Change data folder", "更改数据文件夹")
            }
            close={cancel}
          >
            <div className="stack folderDecision">
              <dl>
                <dt>{t("Original folder", "原文件夹")}</dt>
                <dd dir="auto">{path}</dd>
                <dt>{t("Destination", "目标文件夹")}</dt>
                <dd dir="auto">{destination.path}</dd>
              </dl>
              {destination.existing ? (
                <p>
                  {t(
                    "Open the existing library at the destination. Your current library stays in its original folder.",
                    "打开目标文件夹中的现有录音库。当前录音库将保留在原文件夹中。",
                  )}
                </p>
              ) : (
                <div className="folderOptions">
                  <label className="check">
                    <input
                      type="radio"
                      name="folderAction"
                      checked={mode === "fresh"}
                      disabled={busy}
                      onChange={() => setMode("fresh")}
                    />
                    <span>
                      <strong>{t("Start fresh", "全新开始")}</strong>
                      <small>
                        {t(
                          "Create an empty library. All your files stay in the original folder shown above.",
                          "新建空白录音库。所有文件都保留在上方显示的原文件夹中。",
                        )}
                      </small>
                    </span>
                  </label>
                  {!startupError && (
                    <label className="check">
                      <input
                        type="radio"
                        name="folderAction"
                        checked={mode === "migrate"}
                        disabled={busy}
                        onChange={() => setMode("migrate")}
                      />
                      <span>
                        <strong>{t("Migrate library", "迁移录音库")}</strong>
                        <small>
                          {t(
                            "Copy recordings, transcripts, notes, chats and settings. Keep the original library as a backup.",
                            "复制录音、转写、笔记、对话和设置。原录音库将保留为备份。",
                          )}
                        </small>
                      </span>
                    </label>
                  )}
                </div>
              )}
              {mode === "migrate" && (
                <small>
                  {t(
                    "Saved API keys stay with the original library. Re-enter them in the copied profiles.",
                    "已保存的 API key 仅供原录音库使用。请在复制的配置中重新输入密钥。",
                  )}
                </small>
              )}
              {error && (
                <p className="danger" role="alert">
                  {t(error, messages[error] ?? error)}
                </p>
              )}
              {busy ? (
                <Progress
                  label={
                    mode === "migrate"
                      ? t(
                          "Copying and verifying library…",
                          "正在复制并验证录音库…",
                        )
                      : t("Switching libraries…", "正在切换录音库…")
                  }
                />
              ) : (
                <>
                  <small>
                    {t(
                      "Finch will restart. Unsent chat drafts will be lost.",
                      "Finch 将重启，未发送的对话草稿将丢失。",
                    )}
                  </small>
                  <footer>
                    <button onClick={cancel}>{t("Cancel", "取消")}</button>
                    <button
                      className="primary"
                      disabled={!mode || blocked}
                      onClick={() => void apply()}
                    >
                      {mode === "migrate"
                        ? t("Migrate and restart", "迁移并重启")
                        : mode === "fresh"
                          ? t("Start fresh and restart", "全新开始并重启")
                          : t("Switch and restart", "切换并重启")}
                    </button>
                  </footer>
                </>
              )}
            </div>
          </Modal>,
          document.body,
        )}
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
          "Choose an empty folder to start fresh or migrate your library. You can also open an existing Finch library.",
          "选择空文件夹全新开始或迁移录音库，也可以打开已有的 Finch 录音库。",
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
      {failure && !destination && (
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
