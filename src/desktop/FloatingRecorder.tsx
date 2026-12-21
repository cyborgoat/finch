import { useEffect, useState } from "react"
import { emit, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { GripVertical, Maximize2, Pause, Square } from "lucide-react"
import { call, clock, useText, type CaptureStatus } from "./api"
import { Icon } from "./controls"
import { AllMuted, RecorderControls, useRecorder } from "./RecorderControls"

export function FloatingRecorder() {
  const t = useText()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState("")
  const { reading, update, changing, toggle } = useRecorder(fail)
  const disabled = busy || changing
  const ready = !!reading

  useEffect(() => {
    const off = listen<CaptureStatus>("recorder-time", ({ payload }) =>
      update(payload),
    )
    void off
      .then(() => call("meter"))
      .then(update)
      .catch(() => emit("recorder-action", "restore"))
    return () => {
      void off.then((unlisten) => unlisten())
    }
  }, [update])
  useEffect(() => {
    if (ready) void emit("recorder-action", "ready")
  }, [ready])

  async function act(action: "stop" | "restore") {
    if (!reading || disabled) return
    setBusy(true)
    fail("")
    try {
      await emit("recorder-action", action)
    } catch (e) {
      fail(String(e))
      setBusy(false)
    }
  }

  if (!reading) return null
  const { elapsed, paused } = reading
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
            <div className="recorderTime">
              <span role="timer" aria-label={status}>
                {clock(elapsed).padStart(8, "00:")}
              </span>
              <AllMuted reading={reading} />
            </div>
          </>
        )}
      </div>
      <RecorderControls reading={reading} disabled={disabled} toggle={toggle} />
      <button
        className="icon danger"
        aria-label={stop}
        title={stop}
        disabled={disabled}
        onClick={() => void act("stop")}
      >
        <Square fill="currentColor" />
      </button>
      <span className="recorderDivider" />
      <Icon
        label={t("Restore Finch", "还原 Finch")}
        disabled={disabled}
        onClick={() => void act("restore")}
      >
        <Maximize2 />
      </Icon>
    </div>
  )
}
