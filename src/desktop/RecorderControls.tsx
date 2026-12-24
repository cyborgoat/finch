import { useState } from "react"
import { Mic, MicOff, Pause, Play, Volume2, VolumeX } from "lucide-react"
import { call, useText, type CaptureSource, type CaptureStatus } from "./api"
import { Icon } from "./controls"

type Control = CaptureSource | "pause"

export function SourceMeter({ label, peak }: { label: string; peak: number }) {
  const value = Math.round(Math.sqrt(Math.min(1, peak)) * 100)
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: value + "%" }} />
    </div>
  )
}

export function useRecorder(fail: (message: string) => void) {
  const [reading, update] = useState<CaptureStatus>()
  const [changing, setChanging] = useState(false)

  async function toggle(control: Control) {
    if (!reading || changing) return
    setChanging(true)
    fail("")
    try {
      update(
        control === "pause"
          ? await call("pause_capture", { paused: !reading.paused })
          : await call("set_capture_muted", {
              source: control,
              muted: !reading.muted[control],
            }),
      )
    } catch (error) {
      fail(String(error))
    } finally {
      setChanging(false)
    }
  }

  return { reading, update, changing, toggle }
}

export function AllMuted({ reading }: { reading: CaptureStatus }) {
  const t = useText()
  if (Object.values(reading.muted).includes(false)) return null
  return (
    <span className="allMuted" role="status">
      {t("All muted", "全部静音")}
    </span>
  )
}

export function RecorderControls({
  reading: { muted, paused },
  disabled,
  toggle,
}: {
  reading: CaptureStatus
  disabled: boolean
  toggle: (control: Control) => void
}) {
  const t = useText()
  return (
    <>
      {muted.microphone !== null && (
        <Icon
          disabled={disabled}
          label={
            muted.microphone
              ? t("Unmute microphone", "取消麦克风静音")
              : t("Mute microphone", "静音麦克风")
          }
          onClick={() => toggle("microphone")}
        >
          {muted.microphone ? <MicOff className="danger" /> : <Mic />}
        </Icon>
      )}
      {muted.system !== null && (
        <Icon
          disabled={disabled}
          label={
            muted.system
              ? t("Unmute system audio", "取消系统声音静音")
              : t("Mute system audio", "静音系统声音")
          }
          onClick={() => toggle("system")}
        >
          {muted.system ? <VolumeX className="danger" /> : <Volume2 />}
        </Icon>
      )}
      <span className="recorderDivider" />
      <Icon
        disabled={disabled}
        label={paused ? t("Resume", "继续") : t("Pause", "暂停")}
        onClick={() => toggle("pause")}
      >
        {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
      </Icon>
    </>
  )
}
