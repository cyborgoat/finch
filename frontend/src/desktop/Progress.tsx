import { useEffect, useState } from "react"
import { clock, type Job, useText } from "./api"

function Elapsed({ started }: { started?: number }) {
  const [start] = useState(Date.now)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className="elapsed">{clock((now - (started || start)) / 1000)}</span>
  )
}

export function Progress({
  label,
  percent,
  started,
  compact = false,
  detail,
}: {
  label: string
  percent?: number
  started?: number
  compact?: boolean
  detail?: string
}) {
  return (
    <span className={compact ? "taskProgress compact" : "taskProgress"}>
      <span className="taskLine">
        <span className="taskLabel" role={compact ? undefined : "status"}>
          {label}
        </span>
        {!compact && detail && <span className="taskDetail">{detail}</span>}
        {(!compact || percent === undefined) && <Elapsed started={started} />}
        {percent !== undefined && <strong>{percent}%</strong>}
      </span>
      <span
        className="taskTrack"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span
          style={percent === undefined ? undefined : { width: percent + "%" }}
        />
      </span>
    </span>
  )
}

export function JobProgress({ job, compact }: { job: Job; compact?: boolean }) {
  const t = useText()
  const [done, total] = job.parts ?? [0, 0]
  const label =
    job.stage === "speakers"
      ? t("Identifying speakers", "正在区分说话人")
      : job.stage === "note"
        ? t("Writing note", "正在撰写笔记")
        : job.stage === "prepare"
          ? t("Preparing audio", "正在准备音频")
          : total && done === total
            ? t("Saving transcript", "正在保存转写")
            : t("Transcribing", "正在转写")
  const detail =
    total > 1
      ? job.stage === "turns"
        ? t(`${done} of ${total} turns`, `已完成 ${done}/${total} 个发言片段`)
        : t(`${done} of ${total} parts`, `已完成 ${done}/${total} 段`)
      : undefined
  return (
    <Progress
      label={label}
      detail={detail}
      started={job.started}
      percent={job.progress > 0 ? job.progress : undefined}
      compact={compact}
    />
  )
}
