import { VoiceForm } from "./Voices"
import { labels } from "./labels"
import type { Settings } from "./api"
import { Waveform, PlayerClock } from "./Waveform"
import { Progress } from "./Progress"
import { useCallback, useEffect, useRef, useState } from "react"
import { convertFileSrc } from "@tauri-apps/api/core"
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scissors,
  Fingerprint,
  AudioLines,
  ChevronDown,
  ChevronUp,
} from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import { call, clock, type AudioData, type RecordingData, useText } from "./api"
import { shouldIgnoreKeyboardShortcut } from "@/lib/keyboardShortcuts"
import { Icon, Modal, Picker } from "./controls"

export type PlaybackRequest = {
  at: number
  end?: number
  toggle?: "turn" | "trim"
}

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
  onClip,
  onPlaying,
  onTime,
  edit,
  compact = false,
  toggleCompact,
  markers,
  selection,
  disabled = false,
}: {
  audio: AudioData
  seek?: PlaybackRequest
  update?: (n: number) => void
  onSeek?: (at: number) => void
  onClip?: (clip?: PlaybackRequest) => void
  onPlaying?: (playing: boolean) => void
  onTime?: (at: number) => void
  edit?: () => void
  compact?: boolean
  toggleCompact?: () => void
  markers?: number[]
  selection?: [number, number]
  disabled?: boolean
}) {
  const player = useRef<HTMLAudioElement>(null)
  const stopAt = useRef<PlaybackRequest | undefined>(undefined)
  const [positionRequest, position] = useState<{ at: number }>()
  const t = useText()
  // Managed filenames change when audio is replaced. Ignore import and trim previews.
  const key = update ? "finch.player.at." + audio.file.split(/[\\/]/).pop() : ""
  const [resume] = useState(() => {
    if (selection) return selection[0]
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
      onTime?.(at)
    },
    [update, onTime],
  )
  const seekTo = useCallback(
    (seconds: number) => {
      const at = Math.max(0, Math.min(seconds, duration))
      stopAt.current = undefined
      onClip?.(undefined)
      position({ at })
      player.current!.currentTime = at
      syncTime(at)
      onSeek?.(at)
    },
    [duration, syncTime, onSeek, onClip],
  )
  useEffect(() => {
    const el = player.current!
    if (!seek) return
    const { at, end } = seek
    const sameClip = stopAt.current?.at === at && stopAt.current?.end === end
    if (
      seek.toggle &&
      (sameClip ||
        (seek.toggle === "turn" &&
          !stopAt.current &&
          !el.paused &&
          at <= el.currentTime &&
          el.currentTime < (end ?? at)))
    ) {
      if (el.paused) play(el)
      else el.pause()
      return
    }
    stopAt.current = end === undefined ? undefined : seek
    onClip?.(stopAt.current)
    el.currentTime = at
    position({ at })
    setTime(at)
    play(el)
  }, [seek, onClip])
  useEffect(() => {
    if (!playing || seek?.end === undefined) return
    const el = player.current!
    let timer: number
    function checkEnd() {
      const end = stopAt.current?.end
      if (end === undefined || el.paused) return
      const remaining = (end - el.currentTime) / el.playbackRate
      if (remaining > 0) {
        timer = window.setTimeout(checkEnd, Math.max(10, remaining * 1000))
      } else {
        stopAt.current = undefined
        onClip?.(undefined)
        el.pause()
        el.currentTime = end
      }
    }
    checkEnd()
    return () => clearTimeout(timer)
  }, [playing, seek, rate, onClip])
  const togglePlayback = useCallback(() => {
    const el = player.current!
    if (!el.paused) {
      el.pause()
      return
    }
    // Resuming from the main transport plays continuously.
    stopAt.current = undefined
    onClip?.(undefined)
    position({ at: el.currentTime })
    play(el)
  }, [onClip])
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
        togglePlayback()
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault()
        seekTo(el.currentTime + (e.key === "ArrowLeft" ? -15 : 15))
      }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [update, seekTo, togglePlayback])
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
        onEnded={(e) => {
          stopAt.current = undefined
          onClip?.(undefined)
          savePosition(e.currentTarget)
        }}
        onSeeked={(e) => syncTime(e.currentTarget.currentTime)}
        onPlay={() => {
          setPlaying(true)
          onPlaying?.(true)
        }}
        onPlaying={() => fail(false)}
        onPause={() => {
          setPlaying(false)
          onPlaying?.(false)
        }}
        onError={() => fail(true)}
      />
      <Waveform
        audio={audio}
        time={time}
        compact={compact}
        markers={markers}
        selection={selection}
        seek={seekTo}
        positionRequest={positionRequest}
      />
      <div className="transport">
        <PlayerClock
          time={time}
          duration={duration}
          compact={compact}
          seek={seekTo}
        />
        <div className="playControls">
          <Icon
            label={t("Back 15 seconds", "后退 15 秒")}
            onClick={() => seekTo(player.current!.currentTime - 15)}
          >
            <RotateCcw />
            <span>15</span>
          </Icon>
          <button
            className="play"
            aria-label={playing ? t("Pause", "暂停") : t("Play", "播放")}
            onClick={togglePlayback}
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
            <span>15</span>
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
export function AudioRange({
  r,
  start,
  end,
  left,
  right,
}: {
  r: RecordingData
  start: number
  end: number
  left: (n: number) => void
  right: (n: number) => void
}) {
  const [now, setNow] = useState(0)
  const [seek, jump] = useState<PlaybackRequest>()
  const t = useText()
  return (
    <>
      <Player
        audio={r.audio}
        selection={[start, end]}
        seek={seek}
        onTime={setNow}
      />
      <div className="row">
        <label>
          {t("Start (seconds)", "开始（秒）")}
          <input
            type="number"
            min={0}
            max={end - 0.5}
            step=".01"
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
            step=".01"
            value={end}
            onChange={(e) => right(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="row trimActions">
        <button
          disabled={now > end - 0.5}
          onClick={() => left(Math.floor(now * 100) / 100)}
        >
          {t("Set start here", "设为起点")}
        </button>
        <button
          disabled={now < start + 0.5}
          onClick={() =>
            right(Math.min(r.audio.duration, Math.ceil(now * 100) / 100))
          }
        >
          {t("Set end here", "设为终点")}
        </button>
        <button
          disabled={end - start < 0.5}
          onClick={() => jump({ at: start, end, toggle: "trim" })}
        >
          <AudioLines />
          {t("Preview selection", "试听选区")}
        </button>
      </div>
    </>
  )
}
export function EditAudio({
  r,
  prefs,
  close,
  done,
}: {
  prefs: Settings
  r: RecordingData
  close: () => void
  done: (id: string) => void
}) {
  const [start, left] = useState(0),
    [end, right] = useState(r.audio.duration),
    [silence, toggle] = useState(false)
  const [enroll, setEnroll] = useState(false)
  const [busy, set] = useState(false),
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
        <AudioRange r={r} start={start} end={end} left={left} right={right} />
        <button
          disabled={busy}
          onClick={() => {
            pausePlayback()
            setEnroll(true)
          }}
        >
          <Fingerprint />
          {t(...labels.saveVoice)}
        </button>
        {enroll && (
          <VoiceForm
            prefs={prefs}
            clip={{ record: r, start, end }}
            close={(saved) => {
              setEnroll(false)
              if (saved) close()
            }}
          />
        )}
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
