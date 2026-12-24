import { Progress } from "./Progress"
import { QuickProfile } from "./Profiles"
import { useEffect, useState, useRef, useEffectEvent } from "react"
import { getCurrentWebview } from "@tauri-apps/api/webview"
import { open, confirm } from "@tauri-apps/plugin-dialog"
import { Volume2, Square, Mic, FileUp, PictureInPicture2 } from "lucide-react"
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
import { AllMuted, RecorderControls, useRecorder } from "./RecorderControls"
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
  const [limits, setLimits] = useState<[number, number]>()
  useEffect(() => {
    void call("media_limits").then(setLimits).catch(report)
  }, [])
  const speech = activeProfile(prefs.speech)?.profile
  const warning = speech && connectionWarning(speech, t)
  const [microphone, setMicrophone] = useState(true),
    [system, setSystem] = useState(false),
    [audio, preview] = useState<AudioData>(),
    [title, name] = useState("")
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [drag, over] = useState(false)
  const { reading, update, changing, toggle } = useRecorder((message) => {
    if (!action && message) report(message)
    else fail(message)
  })
  const [floating, setFloating] = useState(false)
  const stopping = useRef(false)
  const active = !!reading
  const disabled = busy || floating || changing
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
        update(undefined)
        stopping.current = false
      }
    })
  }
  useEffect(() => {
    if (!active || disabled) return
    let live = true
    const tick = setInterval(
      () =>
        call("meter")
          .then((status) => {
            if (!live) return
            update(status)
            if (limits && status.elapsed >= limits[0]) autoStop()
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
  }, [active, disabled, update, limits])
  async function minimize() {
    if (!active || disabled || stopping.current) return
    setAction("record")
    setFloating(true)
    fail("")
    try {
      if (await call("float_recorder")) {
        stop()
      } else {
        update(await call("meter"))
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
  const controls = reading && (
    <>
      <RecorderControls reading={reading} disabled={disabled} toggle={toggle} />
      <button className="stop" disabled={disabled} onClick={stop}>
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
            {clock(reading.elapsed)}
            <AllMuted reading={reading} />
          </button>
          {controls}
          <Icon
            label={t("Minimize to floating timer", "最小化为悬浮计时器")}
            disabled={disabled}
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
                          "Fast 模式将分段发送音频，说话人时间可能为估算值。",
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
                    {t("Save locally", "保存到本机")}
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
                  WAV, MP3, M4A, WebM, OGG, FLAC
                  {limits && (
                    <>
                      {" "}
                      · {limits[1] / 1024 ** 3} GiB · {limits[0] / 3600}{" "}
                      {t("hours", "小时")}
                    </>
                  )}
                </p>
              </>
            ) : active ? (
              <>
                <h1 className="center timer">{clock(reading.elapsed)}</h1>
                {(["microphone", "system"] as const).map((source) => {
                  const level = reading[source]
                  if (!level) return null
                  const label =
                    source === "microphone"
                      ? t("Microphone", "麦克风")
                      : t("System audio", "系统声音")
                  const value = Math.round(
                    Math.sqrt(Math.min(1, level.peak)) * 100,
                  )
                  return (
                    <div className="sourceLevel" key={source}>
                      <header>
                        {label}
                        {reading.muted[source] ? (
                          <small>{t("Muted", "已静音")}</small>
                        ) : (
                          level.silent && (
                            <small role="status" className="danger">
                              {t(
                                "No signal for 15 seconds",
                                "已连续 15 秒无信号",
                              )}
                            </small>
                          )
                        )}
                      </header>
                      <div
                        role="meter"
                        aria-label={label}
                        aria-valuenow={value}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <i style={{ width: value + "%" }} />
                      </div>
                    </div>
                  )
                })}
                <p className="center">
                  <AllMuted reading={reading} />
                  {reading.paused
                    ? t("Paused", "已暂停")
                    : t(
                        "Minimize to keep the timer above other apps.",
                        "最小化后，计时器将悬浮在其他应用上方。",
                      )}
                </p>
                <footer>
                  <button
                    className="minimizeRecorder"
                    disabled={disabled}
                    onClick={() => void minimize()}
                  >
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
                    "Choose at least one source. You can mute either while recording.",
                    "请至少选择一个音源。录音时可单独静音。",
                  )}
                </p>
                <div className="captureSources">
                  <label className="check">
                    <Mic />
                    {t("Microphone", "麦克风")}
                    <input
                      type="checkbox"
                      checked={microphone}
                      onChange={(e) => setMicrophone(e.target.checked)}
                    />
                  </label>
                  <label className="check">
                    <Volume2 />
                    {t("System audio", "系统声音")}
                    <input
                      type="checkbox"
                      checked={system}
                      onChange={(e) => setSystem(e.target.checked)}
                    />
                  </label>
                </div>
                <footer>
                  <button
                    className="stop"
                    disabled={!microphone && !system}
                    onClick={() =>
                      void work(async () => {
                        pausePlayback()
                        update(
                          await call("start_capture", { microphone, system }),
                        )
                      })
                    }
                  >
                    {microphone ? <Mic /> : <Volume2 />}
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
