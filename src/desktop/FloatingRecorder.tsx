import { useEffect, useState } from "react"
import { emit, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { GripVertical, Maximize2, Pause, Play, Square } from "lucide-react"
import { call, clock, useText } from "./api"
import { Icon } from "./controls"

type Reading = [seconds: number, paused: boolean]

async function readTimer(): Promise<Reading> {
  const [, seconds, paused] = await call("meter")
  return [seconds, paused]
}

export function FloatingRecorder() {
  const t = useText()
  const [reading, update] = useState<Reading>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState("")
  const ready = !!reading

  useEffect(() => {
    const off = listen<Reading>("recorder-time", ({ payload }) =>
      update(payload),
    )
    void off
      .then(readTimer)
      .then(update)
      .catch(() => emit("recorder-action", "restore"))
    return () => {
      void off.then((unlisten) => unlisten())
    }
  }, [])
  useEffect(() => {
    if (ready) void emit("recorder-action", "ready")
  }, [ready])

  async function act(action: "stop" | "restore" | "pause") {
    if (!reading || busy) return
    setBusy(true)
    fail("")
    try {
      if (action === "pause") {
        await call("pause_capture", { paused: !reading[1] })
        update(await readTimer())
        setBusy(false)
      } else await emit("recorder-action", action)
    } catch (e) {
      fail(String(e))
      setBusy(false)
    }
  }

  if (!reading) return null
  const [seconds, paused] = reading
  const status = paused ? t("Paused", "已暂停") : t("Recording", "录音中")
  const stop = t("Stop and review", "停止并预览")
  return (
    <div
      className="floatingRecorder"
      role="group"
      aria-label={status}
      onKeyDown={(event) => {
        if (event.key === "Escape") void act("restore")
      }}
    >
      <div
        className="recorderHandle"
        title={error || t("Drag to move", "拖动以移动")}
        onMouseDown={(event) => {
          if (event.button === 0)
            void getCurrentWindow()
              .startDragging()
              .catch((e) => fail(String(e)))
        }}
      >
        <GripVertical aria-hidden />
        {error ? (
          <span className="danger" role="alert">
            {error}
          </span>
        ) : (
          <>
            {paused ? (
              <Pause className="pausedMark" fill="currentColor" />
            ) : (
              <b className="red" />
            )}
            <span role="timer" aria-label={status}>
              {clock(seconds).padStart(8, "00:")}
            </span>
          </>
        )}
      </div>
      <Icon
        label={paused ? t("Resume", "继续") : t("Pause", "暂停")}
        disabled={busy}
        onClick={() => void act("pause")}
      >
        {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
      </Icon>
      <button
        className="icon danger"
        aria-label={stop}
        title={stop}
        disabled={busy}
        onClick={() => void act("stop")}
      >
        <Square fill="currentColor" />
      </button>
      <span className="recorderDivider" />
      <Icon
        label={t("Restore Finch", "还原 Finch")}
        disabled={busy}
        onClick={() => void act("restore")}
      >
        <Maximize2 />
      </Icon>
    </div>
  )
}
