import { Progress } from "./Progress"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react"
import { convertFileSrc } from "@tauri-apps/api/core"
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scissors,
  AudioLines,
  ChevronDown,
  ChevronUp,
} from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import { call, clock, type AudioData, type RecordingData, useText } from "./api"
import { shouldIgnoreKeyboardShortcut } from "@/lib/keyboardShortcuts"
import { Icon, Modal, Picker } from "./controls"

export type PlaybackRequest = { at: number; end?: number }

const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2, 5]
const speedKey = "finch.player.speed"

function readNumber(key: string) {
  try {
    return Number(localStorage.getItem(key)) || 0
  } catch {
    return 0
  }
}

function rememberNumber(key: string, value: number) {
  try {
    if (!value) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  } catch {
    // Playback still works when the webview cannot persist preferences.
  }
}

export function pausePlayback() {
  document.querySelectorAll("audio").forEach((audio) => audio.pause())
}

export function Player({
  audio,
  seek,
  update,
  onSeek,
  edit,
  compact = false,
  toggleCompact,
  markers,
  disabled = false,
}: {
  audio: AudioData
  seek?: PlaybackRequest
  update?: (n: number) => void
  onSeek?: (at: number) => void
  edit?: () => void
  compact?: boolean
  toggleCompact?: () => void
  markers?: number[]
  disabled?: boolean
}) {
  const player = useRef<HTMLAudioElement>(null)
  const stopAt = useRef<number | undefined>(undefined)
  const t = useText()
  // Managed filenames change when audio is replaced. Ignore import and trim previews.
  const key = update ? "finch.player.at." + audio.file.split(/[\\/]/).pop() : ""
  const [resume] = useState(() => {
    const saved = key ? readNumber(key) : 0
    return saved > 0 && saved < audio.duration - 1 ? saved : 0
  })
  const [time, setTime] = useState(resume),
    [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(() => {
      const speed = key && readNumber(speedKey)
      return speed && speeds.includes(speed) ? speed : 1
    }),
    [broken, fail] = useState(false)
  const duration = audio.duration
  const toggleLabel = compact
    ? t("Expand player", "展开播放器")
    : t("Collapse player", "收起播放器")
  function play(el: HTMLAudioElement) {
    void el.play().catch((e) => {
      if (e.name !== "AbortError") fail(true)
    })
  }
  const lastSaved = useRef(resume)
  function savePosition(el: HTMLAudioElement) {
    if (!key || !el.readyState) return
    const value =
      el.ended || el.currentTime >= duration - 1
        ? 0
        : Math.floor(el.currentTime)
    if (value !== lastSaved.current) {
      lastSaved.current = value
      rememberNumber(key, value)
    }
  }
  const syncTime = useCallback(
    (at: number) => {
      setTime(at)
      update?.(at)
    },
    [update],
  )
  const seekTo = useCallback(
    (seconds: number) => {
      const at = Math.max(0, Math.min(seconds, duration))
      stopAt.current = undefined
      player.current!.currentTime = at
      syncTime(at)
      onSeek?.(at)
    },
    [duration, syncTime, onSeek],
  )
  function scrub(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    if (width) seekTo(((e.clientX - left) / width) * duration)
  }
  useEffect(() => {
    const el = player.current!
    stopAt.current = seek?.end
    if (seek) {
      el.currentTime = seek.at
      play(el)
    }
  }, [seek])
  useEffect(() => {
    if (!playing || seek?.end === undefined) return
    const el = player.current!
    let timer: number
    function checkEnd() {
      const end = stopAt.current
      if (end === undefined || el.paused) return
      const remaining = (end - el.currentTime) / el.playbackRate
      if (remaining > 0) {
        timer = window.setTimeout(checkEnd, Math.max(10, remaining * 1000))
      } else {
        stopAt.current = undefined
        el.pause()
        el.currentTime = end
      }
    }
    checkEnd()
    return () => clearTimeout(timer)
  }, [playing, seek, rate])
  useEffect(() => {
    if (!update) return
    function key(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        shouldIgnoreKeyboardShortcut(e) ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      const el = player.current!
      if (e.code === "Space") {
        e.preventDefault()
        if (el.paused) play(el)
        else el.pause()
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault()
        seekTo(el.currentTime + (e.key === "ArrowLeft" ? -15 : 15))
      }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [update, seekTo])
  const bars = useMemo(
    () =>
      Array.from({ length: compact ? 0 : 190 }, (_, i) =>
        Math.max(
          0,
          ...audio.peaks.slice(
            Math.floor((i * audio.peaks.length) / 190),
            Math.floor(((i + 1) * audio.peaks.length) / 190),
          ),
        ),
      ),
    [audio.peaks, compact],
  )
  const maximum = Math.max(...bars, 0.01)
  const fraction = duration > 0 ? Math.min(time / duration, 1) : 0
  const position = `${100 * fraction}%`
  return (
    <div className={compact ? "player compactPlayer" : "player"}>
      <audio
        ref={player}
        src={convertFileSrc(audio.file)}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget
          el.playbackRate = rate
          if (!seek && resume && !el.currentTime) {
            el.currentTime = resume
            syncTime(resume)
          }
        }}
        onTimeUpdate={(e) => {
          syncTime(e.currentTarget.currentTime)
          savePosition(e.currentTarget)
        }}
        onEnded={(e) => savePosition(e.currentTarget)}
        onSeeked={(e) => syncTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPlaying={() => fail(false)}
        onPause={() => setPlaying(false)}
        onError={() => fail(true)}
      />
      <div
        className={compact ? "slimSeek" : "wave"}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          scrub(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
        }}
      >
        {compact ? (
          <span style={{ width: position }} />
        ) : (
          <span className="playhead" style={{ left: position }} />
        )}
        {bars.map((n, i) => (
          <i
            key={i}
            className={(i + 0.5) / bars.length <= fraction ? "played" : ""}
            style={{
              height: Math.max(4, 100 * Math.pow(n / maximum, 0.65)) + "%",
            }}
          />
        ))}
        {duration > 0 &&
          markers?.map((at, index) => (
            <b
              key={index}
              className="waveHit"
              aria-hidden
              style={{ left: Math.min(99.8, (100 * at) / duration) + "%" }}
            />
          ))}
        <input
          aria-label={t("Seek", "跳转")}
          type="range"
          min={0}
          max={duration}
          step=".01"
          value={time}
          onChange={(e) => seekTo(e.currentTarget.valueAsNumber)}
        />
      </div>
      <div className="transport">
        <span className="playerTime">
          {clock(time)} {!compact && <em>/ {clock(duration)}</em>}
        </span>
        <div className="playControls">
          <Icon
            label={t("Back 15 seconds", "后退 15 秒")}
            onClick={() => seekTo(player.current!.currentTime - 15)}
          >
            <RotateCcw />
          </Icon>
          <button
            className="play"
            aria-label={playing ? t("Pause", "暂停") : t("Play", "播放")}
            onClick={() =>
              playing ? player.current!.pause() : play(player.current!)
            }
          >
            {playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <Icon
            label={t("Forward 15 seconds", "前进 15 秒")}
            onClick={() => seekTo(player.current!.currentTime + 15)}
          >
            <RotateCw />
          </Icon>
        </div>
        <div className="playerTools">
          {compact && <span>{clock(duration)}</span>}
          <Picker
            className="rate"
            value={String(rate)}
            label={t("Playback speed", "播放速度")}
            options={speeds.map((v) => [String(v), `${v}×`])}
            onChange={(value) => {
              player.current!.playbackRate = Number(value)
              setRate(Number(value))
              if (key) rememberNumber(speedKey, Number(value))
            }}
          />
          {edit && (
            <Icon
              disabled={disabled}
              label={t("Edit audio", "编辑音频")}
              onClick={() => {
                player.current?.pause()
                edit()
              }}
            >
              <Scissors />
            </Icon>
          )}
          {toggleCompact && (
            <button
              type="button"
              className="icon"
              aria-expanded={!compact}
              aria-label={toggleLabel}
              title={toggleLabel}
              onClick={toggleCompact}
            >
              {compact ? <ChevronDown /> : <ChevronUp />}
            </button>
          )}
        </div>
      </div>
      {broken && (
        <p className="danger">
          {t(
            "Cannot play this audio. Check that the file is available.",
            "无法播放，请确认音频文件存在。",
          )}
        </p>
      )}
    </div>
  )
}
export function EditAudio({
  r,
  close,
  done,
}: {
  r: RecordingData
  close: () => void
  done: (id: string) => void
}) {
  const [start, left] = useState(0),
    [end, right] = useState(r.audio.duration),
    [silence, toggle] = useState(false)
  const [seek, jump] = useState<{ at: number }>(),
    [busy, set] = useState(false),
    [error, fail] = useState("")
  const t = useText()
  async function submit(replace: boolean) {
    if (
      replace &&
      !(await confirm(
        t(
          "Replace the audio and clear its transcript? Existing notes will be kept.",
          "替换音频并清除转写文本？已有笔记将保留。",
        ),
        { kind: "warning" },
      ))
    )
      return
    fail("")
    set(true)
    try {
      done(
        await call("edit_audio", {
          id: r.id,
          edit: { start, end, silence, replace },
        }),
      )
    } catch (e) {
      fail(String(e))
      set(false)
    }
  }
  return (
    <Modal
      title={t("Edit audio", "编辑音频")}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="stack">
        <Player audio={r.audio} seek={seek} />
        <div className="row">
          <label>
            {t("Start (seconds)", "开始（秒）")}
            <input
              type="number"
              min={0}
              max={end - 0.5}
              step=".1"
              value={start}
              onChange={(e) => left(Number(e.target.value))}
            />
          </label>
          <label>
            {t("End (seconds)", "结束（秒）")}
            <input
              type="number"
              max={r.audio.duration}
              min={start + 0.5}
              step=".1"
              value={end}
              onChange={(e) => right(Number(e.target.value))}
            />
          </label>
        </div>
        <button onClick={() => jump({ at: start })}>
          <AudioLines />
          {t("Play from start point", "从起点播放")}
        </button>
        <label className="check">
          <input
            type="checkbox"
            checked={silence}
            onChange={(e) => toggle(e.target.checked)}
          />
          {t("Remove silence", "移除静音")}
        </label>
        {error && <span className="danger">{error}</span>}
        {busy && (
          <Progress label={t("Processing audio edits", "正在处理音频编辑")} />
        )}
        <footer>
          <button disabled={busy} onClick={() => void submit(true)}>
            {t("Replace original", "替换原录音")}
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() => void submit(false)}
          >
            {t("Save a copy", "另存为副本")}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
