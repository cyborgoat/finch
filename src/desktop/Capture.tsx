import { Progress } from "./Progress"
import { QuickProfile } from "./Profiles"
import { useEffect, useState, useRef, useEffectEvent } from "react"
import { getCurrentWebview } from "@tauri-apps/api/webview"
import { open, confirm } from "@tauri-apps/plugin-dialog"
import {
  Pause,
  Play,
  Square,
  Mic,
  FileUp,
  PictureInPicture2,
} from "lucide-react"
import {
  activeProfile,
  call,
  clock,
  connectionWarning,
  report,
  refresh,
  useText,
  type AudioData,
  type Settings,
} from "./api"
import { Modal, Icon } from "./controls"
import { pausePlayback, Player } from "./Player"
export type Action = "record" | "import" | null
export function Capture({
  prefs,
  action,
  setAction,
  done,
  busyChanged,
}: {
  prefs: Settings
  action: Action
  setAction: (a: Action) => void
  done: (id: string) => void
  busyChanged: (v: boolean) => void
}) {
  const t = useText()
  const speech = activeProfile(prefs.speech)?.profile
  const warning = speech && connectionWarning(speech, t)
  const [system, setSystem] = useState(false),
    [mode, setMode] = useState<"idle" | "recording" | "paused">("idle"),
    [audio, preview] = useState<AudioData>(),
    [title, name] = useState("")
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [drag, over] = useState(false)
  const [seconds, timer] = useState(0),
    [levels, level] = useState<number[]>([])
  const [floating, setFloating] = useState(false)
  const stopping = useRef(false)
  const active = mode !== "idle"
  function defaultTitle() {
    return (
      t("Recording", "录音") +
      " " +
      new Date().toLocaleString(prefs.language, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    )
  }
  async function work(task: () => Promise<void>) {
    setBusy(true)
    fail("")
    try {
      await task()
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  function load(path: string) {
    setAction("import")
    void work(async () => {
      name(
        path
          .split(/[\\/]/)
          .pop()!
          .replace(/\.[^.]+$/, ""),
      )
      preview(await call("import_audio", { path }))
    })
  }
  useEffect(
    () => busyChanged(active || !!audio || busy),
    [busyChanged, active, audio, busy],
  )
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (active || busy || audio || document.querySelector("dialog[open]"))
        return
      over(payload.type === "enter" || payload.type === "over")
      if (payload.type === "drop" && payload.paths[0]) load(payload.paths[0])
    })
    return () => {
      void unlisten.then((fn) => fn())
    }
  })
  const autoStop = useEffectEvent(() => stop())
  function stop() {
    if (stopping.current) return
    stopping.current = true
    setAction("record")
    void work(async () => {
      try {
        preview(await call("stop_capture"))
        name(defaultTitle())
      } finally {
        setMode("idle")
        stopping.current = false
      }
    })
  }
  useEffect(() => {
    if (!active || busy || floating) return
    let live = true
    const tick = setInterval(
      () =>
        call("meter")
          .then(([n, s]) => {
            if (!live) return
            timer(s)
            if (mode === "recording")
              level((history) => [...history.slice(-63), n])
            if (s >= 7200) autoStop()
          })
          .catch((e) => {
            if (live) {
              report(e)
              autoStop()
            }
          }),
      90,
    )
    return () => {
      live = false
      clearInterval(tick)
    }
  }, [active, busy, mode, floating])
  async function minimize() {
    if (!active || busy || floating || stopping.current) return
    setAction("record")
    setFloating(true)
    fail("")
    try {
      if (await call("float_recorder")) {
        stop()
      } else {
        const [, elapsed, paused] = await call("meter")
        timer(elapsed)
        setMode(paused ? "paused" : "recording")
      }
    } catch (e) {
      fail(String(e))
    } finally {
      setFloating(false)
    }
  }
  function close() {
    if (busy || floating) return
    if (audio) {
      void confirm(t("Discard this unsaved audio?", "丢弃尚未保存的音频？"), {
        kind: "warning",
      })
        .then(async (ok) => {
          if (ok) {
            await call("discard_audio", { file: audio.file })
            preview(undefined)
            setAction(null)
          }
        })
        .catch(report)
      return
    }
    fail("")
    setAction(null)
  }
  function save(transcribe: boolean) {
    void work(async () => {
      const id = await call("save_audio", {
        file: audio!.file,
        title: title.trim() || defaultTitle(),
      })
      preview(undefined)
      setAction(null)
      done(id)
      if (transcribe && speech) {
        try {
          await call("process", {
            id,
            kind: "speech",
            profile: speech,
          })
        } catch (e) {
          report(e)
        } finally {
          refresh(id)
        }
      }
    })
  }
  const controls = (
    <>
      <Icon
        disabled={busy || floating}
        label={mode === "paused" ? t("Resume", "继续") : t("Pause", "暂停")}
        onClick={() =>
          void work(async () => {
            await call("pause_capture", { paused: mode !== "paused" })
            setMode(mode === "paused" ? "recording" : "paused")
          })
        }
      >
        {mode === "paused" ? <Play /> : <Pause />}
      </Icon>
      <button className="stop" disabled={busy || floating} onClick={stop}>
        <Square fill="currentColor" />
        {t("Stop", "停止")}
      </button>
    </>
  )
  return (
    <>
      {drag && (
        <div className="drop">
          <FileUp />
          {t("Drop audio to import", "松开以导入音频")}
        </div>
      )}
      {active && !action && (
        <div className="mini">
          <button className="plain" onClick={() => setAction("record")}>
            <b className="red" />
            {clock(seconds)}
          </button>
          {controls}
          <Icon
            label={t("Minimize to floating timer", "最小化为悬浮计时器")}
            disabled={busy}
            onClick={() => void minimize()}
          >
            <PictureInPicture2 />
          </Icon>
        </div>
      )}
      {action && (
        <Modal
          title={
            audio
              ? t("Review audio", "预览音频")
              : action === "record"
                ? t("Record audio", "录音")
                : t("Import audio", "导入音频")
          }
          close={close}
        >
          <div className="stack">
            {busy ? (
              <Progress
                label={
                  audio
                    ? t("Saving recording", "正在保存录音")
                    : action === "import"
                      ? t("Importing audio", "正在导入音频")
                      : active
                        ? t("Preparing recording", "正在处理录音")
                        : t("Starting recording", "正在启动录音")
                }
              />
            ) : audio ? (
              <>
                <Player audio={audio} />
                <label>
                  {t("Title", "标题")}
                  <input value={title} onChange={(e) => name(e.target.value)} />
                </label>
                <QuickProfile kind="speech" profiles={prefs.speech} />
                <p>
                  {speech
                    ? t("Transcribe sends audio to ", "转写将发送音频至 ") +
                      speech.url +
                      " · " +
                      speech.model
                    : t(
                        "Save locally. Set up a speech model later in Settings.",
                        "先保存到本机，稍后可在设置中配置语音识别模型。",
                      )}
                </p>
                {warning && <small className="danger">{warning}</small>}
                {speech && prefs.diarization && (
                  <small>
                    {speech.mode === "fast"
                      ? t(
                          "Fast mode sends audio in chunks. Speaker timing may be approximate.",
                          "快速模式将分段发送音频，说话人时间可能为估算值。",
                        )
                      : t(
                          "Separate requests per speaker turn may increase API usage.",
                          "每个说话片段单独请求，可能增加 API 用量。",
                        )}
                  </small>
                )}
                <footer>
                  <button onClick={close}>{t("Discard", "丢弃")}</button>
                  <button className="primary" onClick={() => save(false)}>
                    {t("Save", "保存")}
                  </button>
                  {speech && (
                    <button onClick={() => save(true)}>
                      {t("Save & transcribe", "保存并转写")}
                    </button>
                  )}
                </footer>
              </>
            ) : action === "import" ? (
              <>
                <button
                  className="filepick"
                  onClick={() =>
                    void open({
                      multiple: false,
                      filters: [
                        {
                          name: "Audio",
                          extensions: [
                            "mp3",
                            "m4a",
                            "flac",
                            "wav",
                            "ogg",
                            "webm",
                          ],
                        },
                      ],
                    })
                      .then((path) => {
                        if (path) load(path)
                      })
                      .catch((e) => fail(String(e)))
                  }
                >
                  <FileUp />
                  {t("Choose an audio file", "选择音频文件")}
                </button>
                <p>
                  WAV, MP3, M4A, WebM, OGG, FLAC · 500 MB ·{" "}
                  {t("2 hours", "2 小时")}
                </p>
              </>
            ) : active ? (
              <>
                <h1 className="center timer">{clock(seconds)}</h1>
                <div className="wave live">
                  {Array.from({ length: 64 }, (_, i) => (
                    <i
                      key={i}
                      style={{
                        height:
                          Math.max(
                            4,
                            Math.sqrt(levels[i + levels.length - 64] || 0) *
                              100,
                          ) + "%",
                      }}
                    />
                  ))}
                </div>
                <p className="center">
                  {mode === "paused"
                    ? t("Paused", "已暂停")
                    : t(
                        "Minimize to keep the timer above other apps.",
                        "最小化后，计时器将悬浮在其他应用上方。",
                      )}
                </p>
                <footer>
                  <button disabled={floating} onClick={() => void minimize()}>
                    <PictureInPicture2 />
                    {t("Minimize", "最小化")}
                  </button>
                  {controls}
                </footer>
              </>
            ) : (
              <>
                <p>
                  {t(
                    "Your microphone records directly to this computer.",
                    "麦克风音频将录制到本机。",
                  )}
                </p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={system}
                    onChange={(e) => setSystem(e.target.checked)}
                  />
                  {t("Include system audio", "同时录制系统声音")}
                </label>
                <footer>
                  <button
                    className="stop"
                    onClick={() =>
                      void work(async () => {
                        pausePlayback()
                        await call("start_capture", { system })
                        timer(0)
                        level([])
                        setMode("recording")
                      })
                    }
                  >
                    <Mic />
                    {t("Start recording", "开始录音")}
                  </button>
                </footer>
              </>
            )}
            {error && (
              <span className="danger" role="alert">
                {error}
              </span>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
