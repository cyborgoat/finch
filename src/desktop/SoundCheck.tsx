import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react"
import { AudioLines, Check, Mic, Square, Volume2 } from "lucide-react"
import {
  call,
  clock,
  useText,
  type AudioData,
  type CaptureSource,
  type CaptureStatus,
  type RecordingVolume,
  type Settings,
} from "./api"
import { pausePlayback, Player } from "./Player"
import { SourceMeter } from "./RecorderControls"
import type { ExitGuard } from "./unsaved"

const defaults = { microphone: 100, system: 100 }
const errors: Record<string, string> = {
  "Microphone access denied. Enable Finch in Privacy & Security.":
    "无法访问麦克风。请在“隐私与安全性”中允许 Finch 使用麦克风。",
  "Allow system audio capture in Privacy & Security, or turn off system audio.":
    "请在“隐私与安全性”中允许 Finch 录制系统声音，或关闭系统声音测试。",
  "Audio device unavailable": "音频设备不可用，请检查设备连接。",
  "No audio captured. Check audio devices and permissions.":
    "未录到声音，请检查音频设备和权限。",
  "Already recording": "请先结束当前录音。",
}

export function SoundCheck({
  ref,
  blocked,
  saved = defaults,
  save,
  lock,
}: {
  ref: Ref<ExitGuard>
  blocked: boolean
  saved: RecordingVolume
  save: (patch: Partial<Settings>) => Promise<void>
  lock: (busy: boolean) => void
}) {
  const t = useText()
  const [selected, select] = useState({ microphone: true, system: false })
  const [draft, setDraft] = useState<RecordingVolume>()
  const volume = draft ?? saved
  const pending = useRef<number>(undefined)
  const [reading, update] = useState<CaptureStatus>()
  const [peaks, setPeaks] = useState({ microphone: 0, system: 0 })
  const [clip, setClip] = useState<AudioData | null>(null)
  const [error, fail] = useState("")
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const active = !!reading

  // Meter updates use the slider immediately. Coalesce writes while dragging.
  function persist(next: RecordingVolume) {
    clearTimeout(pending.current)
    pending.current = undefined
    void save({ recording_volume: next }).then(() => {
      setDraft((current) => (current === next ? undefined : current))
    })
  }
  function change(next: RecordingVolume) {
    setDraft(next)
    clearTimeout(pending.current)
    pending.current = window.setTimeout(() => persist(next), 300)
  }

  async function work(task: () => Promise<void>) {
    if (working.current) return false
    working.current = true
    setBusy(true)
    lock(true)
    fail("")
    try {
      await task()
      return true
    } catch (e) {
      fail(t(String(e), errors[String(e)] ?? String(e)))
      return false
    } finally {
      working.current = false
      setBusy(false)
      lock(false)
    }
  }
  async function discard() {
    if (!clip) return
    pausePlayback()
    setClip(null)
    await call("discard_audio", { file: clip.file })
  }
  function observe(status: CaptureStatus) {
    update(status)
    setPeaks((previous) => ({
      microphone: Math.max(previous.microphone, status.microphone?.peak ?? 0),
      system: Math.max(previous.system, status.system?.peak ?? 0),
    }))
  }
  function start() {
    return work(async () => {
      pausePlayback()
      await discard()
      setPeaks({ microphone: 0, system: 0 })
      observe(
        await call("start_capture", { ...selected, volume, soundCheck: true }),
      )
    })
  }
  function finish(preview: boolean) {
    return work(async () => {
      update(undefined)
      setClip(await call("finish_sound_check", { preview }))
    })
  }
  useImperativeHandle(ref, () => ({
    async canLeave() {
      if (pending.current !== undefined) persist(volume)
      if (active) return finish(false)
      if (clip) return work(discard)
      return !working.current
    },
  }))

  const levels = useEffectEvent(() => call("check_levels", { volume }))
  const stop = useEffectEvent(finish)
  useEffect(() => {
    if (!active) return
    let live = true
    let timer: number
    async function tick() {
      try {
        const status = await levels()
        if (!live) return
        observe(status)
        if (status.elapsed >= 10) void stop(true)
        else timer = window.setTimeout(tick, 100)
      } catch (e) {
        if (live && (await stop(false))) fail(String(e))
      }
    }
    timer = window.setTimeout(tick, 100)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [active])

  function signal(source: CaptureSource) {
    if (peaks[source] >= 1)
      return (
        <small className="danger">
          {t("Too loud. Lower the volume.", "声音过大，请调低音量。")}
        </small>
      )
    if (peaks[source] > 0.001)
      return (
        <small className="success">
          <Check />
          {t("Signal detected", "已检测到声音")}
        </small>
      )
    return clip ? (
      <small className="danger">{t("No signal", "未检测到声音")}</small>
    ) : (
      <small>{t("Listening…", "正在检测…")}</small>
    )
  }

  return (
    <div className="stack soundCheck">
      <p>
        {t(
          "Adjust the volume for new recordings in Finch. Your device volume stays the same.",
          "调整 Finch 新录音的音量，不会改变设备音量。",
        )}
      </p>
      {(["microphone", "system"] as const).map((source) => {
        const mic = source === "microphone"
        const label = mic
          ? t("Microphone", "麦克风")
          : t("System audio", "系统声音")
        const testing = selected[source] && (active || !!clip)
        return (
          <div key={source} className="sourceLevel">
            <header>
              <label htmlFor={source + "Volume"}>
                {mic ? <Mic /> : <Volume2 />}
                {label}
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  aria-label={
                    mic
                      ? t("Test microphone", "测试麦克风")
                      : t("Test system audio", "测试系统声音")
                  }
                  checked={selected[source]}
                  disabled={busy || active}
                  onChange={(e) => {
                    select({ ...selected, [source]: e.target.checked })
                    fail("")
                    if (clip) void work(discard)
                  }}
                />
                {t("Include in check", "参与测试")}
              </label>
            </header>
            <div className="volumeSlider">
              <input
                id={source + "Volume"}
                type="range"
                min={0}
                max={200}
                step={5}
                value={volume[source]}
                aria-valuetext={volume[source] + "%"}
                onChange={(e) =>
                  change({ ...volume, [source]: e.target.valueAsNumber })
                }
              />
              <output htmlFor={source + "Volume"}>{volume[source]}%</output>
            </div>
            {testing && (
              <SourceMeter
                label={label}
                peak={reading?.[source]?.peak ?? peaks[source]}
              />
            )}
            <header>
              <small>
                {mic
                  ? t("Speak at your usual volume.", "请用平时的音量说话。")
                  : t("Play audio in another app.", "请在其他应用中播放声音。")}
              </small>
              {testing && signal(source)}
            </header>
          </div>
        )
      })}
      <div className="checkActions">
        {reading ? (
          <>
            <button
              className="stop"
              disabled={busy || reading.elapsed < 0.3}
              onClick={() => void finish(true)}
            >
              <Square fill="currentColor" />
              {t("Stop check", "停止测试")}
            </button>
            <button disabled={busy} onClick={() => void finish(false)}>
              {t("Cancel", "取消")}
            </button>
            <b role="timer">{clock(reading.elapsed)} / 00:10</b>
          </>
        ) : (
          <button
            className="primary"
            disabled={
              blocked || busy || (!selected.microphone && !selected.system)
            }
            onClick={() => void start()}
          >
            <AudioLines />
            {busy
              ? t("Working…", "处理中…")
              : clip
                ? t("Check again", "重新测试")
                : t("Start check", "开始测试")}
          </button>
        )}
        <button
          className="plain"
          disabled={volume.microphone === 100 && volume.system === 100}
          onClick={() => change(defaults)}
        >
          {t("Reset levels", "重置音量")}
        </button>
      </div>
      {error ? (
        <p role="alert" className="danger">
          {error}
        </p>
      ) : blocked ? (
        <p role="status">
          {t(
            "Finish recording before starting a sound check.",
            "请先结束当前录音再测试声音。",
          )}
        </p>
      ) : !selected.microphone && !selected.system ? (
        <p role="status">
          {t(
            "Select at least one source to check.",
            "请至少选择一个音源进行测试。",
          )}
        </p>
      ) : (
        <p>
          {t(
            "Record up to 10 seconds and listen back. Finch deletes the sample when you leave or start another check.",
            "最多录制 10 秒并回放。离开此页或重新测试时，Finch 会删除样本。",
          )}
        </p>
      )}
      {clip && <Player key={clip.file} audio={clip} compact />}
    </div>
  )
}
