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
  hideTime = false,
}: {
  label: string
  percent?: number
  started?: number
  compact?: boolean
  detail?: string
  hideTime?: boolean
}) {
  return (
    <span className={compact ? "taskProgress compact" : "taskProgress"}>
      <span className="taskLine">
        <span className="taskLabel" role={compact ? undefined : "status"}>
          {label}
        </span>
        {!compact && detail && <span className="taskDetail">{detail}</span>}
        {!hideTime && (!compact || percent === undefined) && (
          <Elapsed started={started} />
        )}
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
  const phases: Record<string, string> = {
    waiting: t("Waiting for speaker analysis", "等待区分说话人"),
    loading: t("Loading speaker models", "正在加载说话人模型"),
    reading: t("Reading audio", "正在读取音频"),
    segmenting: t("Detecting speech", "正在检测语音"),
    embedding: t("Analyzing voices", "正在分析声音"),
    clustering: t("Grouping speakers", "正在区分说话人"),
    matching: t("Matching voiceprint", "正在匹配声纹"),
    cached: t("Reusing speakers", "已复用说话人"),
    ready: t("Speakers identified", "已区分说话人"),
  }
  const speaker = job.speaker_stage && phases[job.speaker_stage]
  const labels: Record<string, string> = {
    waiting_model: t("Waiting for the model", "正在等待模型"),
    retry_speech: t("Retrying transcription", "正在重试转写"),
    compact_note: t("Compressing content", "正在压缩内容"),
    rate_limit: t(
      "Waiting for the model’s rate limit to reset",
      "正在等待模型解除请求频率限制",
    ),
    retry_note: t("Retrying empty response", "正在重试空白回复"),
    extract: t("Reviewing transcript", "分批阅读转写"),
    merge: t("Consolidating findings", "正在整合要点"),
    compose:
      job.kind === "meeting_summary"
        ? t("Writing summary", "正在撰写摘要")
        : t("Writing note", "正在撰写笔记"),
    note:
      job.kind === "meeting_summary"
        ? t("Preparing summary", "正在准备摘要")
        : t("Preparing note", "正在准备笔记"),
    align: t("Aligning transcript", "正在对齐转写"),
    prepare: t("Preparing audio", "正在准备音频"),
  }
  const label =
    labels[job.stage] ??
    (total && done === total
      ? t("Transcribed", "已转写")
      : t("Transcribing", "正在转写"))
  const detail =
    total > 1
      ? job.stage === "compose"
        ? t(
            done + " of " + total + " sections",
            "已完成 " + done + "/" + total + " 个章节",
          )
        : job.stage === "turns"
          ? t(`${done} of ${total} turns`, `已完成 ${done}/${total} 个发言片段`)
          : t(`${done} of ${total} parts`, `已完成 ${done}/${total} 段`)
      : undefined
  const onlySpeakers = job.kind === "speakers"
  if (compact || !speaker || onlySpeakers) {
    const waitingOnSpeakers =
      !!speaker &&
      job.speaker_progress < 100 &&
      (onlySpeakers || total === done)
    return (
      <Progress
        label={waitingOnSpeakers || onlySpeakers ? speaker || label : label}
        detail={detail}
        started={job.started}
        percent={job.progress || undefined}
        compact={compact}
      />
    )
  }
  return (
    <div className="jobTracks">
      <Progress
        label={label}
        detail={detail}
        started={job.started}
        percent={done ? Math.floor((100 * done) / total) : undefined}
      />
      <Progress
        label={speaker}
        hideTime
        percent={job.speaker_progress || undefined}
      />
    </div>
  )
}
