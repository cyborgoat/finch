import { QuickProfile } from "./Profiles"
import { useEffect, useRef, useState, useMemo } from "react"
import {
  AudioLines,
  ArrowDown,
  RefreshCw,
  Settings2,
  UsersRound,
  Play,
} from "lucide-react"
import {
  type RecordingData,
  type Segment,
  clock,
  useText,
  type Settings,
} from "./api"
import { Icon } from "./controls"

export function Transcript({
  preview,
  r,
  prefs,
  time,
  seek,
  rename,
  run,
  setup,
  analyze,
  speakers,
}: {
  preview?: Segment[]
  r: RecordingData
  prefs: Settings
  time: number
  seek: (n: number) => void
  rename: (v: string) => void
  run: () => void
  setup: () => void
  analyze: () => void
  speakers: () => void
}) {
  const partial = !!preview?.length
  const { text, language } = r.transcript
  const segments = partial ? preview : r.transcript.segments
  const t = useText()
  const panel = useRef<HTMLDivElement>(null)
  const [follow, setFollow] = useState(true)
  const [filter, only] = useState<string>()
  const groups = useMemo(() => {
    const map = new Map<string, { color: number; seconds: number }>()
    for (const s of segments) {
      if (!s.speaker) continue
      const person = map.get(s.speaker) ?? { color: map.size % 6, seconds: 0 }
      person.seconds += s.end - s.start
      map.set(s.speaker, person)
    }
    return map
  }, [segments])
  const current = filter && groups.has(filter) ? filter : undefined
  const active = segments.findIndex((s) => s.start <= time && s.end > time)
  useEffect(() => {
    if (!follow || active < 0 || current) return
    panel.current
      ?.querySelector<HTMLElement>("[data-active=true]")
      ?.scrollIntoView({ block: "nearest" })
  }, [active, follow, current])
  const ready = !!prefs.speech[0]?.model
  const busy = r.job?.status === "running"
  const local = r.job?.stage === "speakers"
  const command = (
    <button
      disabled={busy}
      className={text || segments.length ? "plain" : "primary"}
      onClick={ready ? run : setup}
    >
      {ready ? text ? <RefreshCw /> : <AudioLines /> : <Settings2 />}
      {ready
        ? text
          ? t("Transcribe again", "重新转写")
          : t("Transcribe", "转写")
        : t("Set up speech model", "配置语音识别模型")}
    </button>
  )
  const analyzeLabel = t("Identify speakers", "区分说话人")
  return (
    <section className="transcript">
      <header>
        <h2>
          {partial
            ? t("Live preview", "实时预览")
            : t("Transcript", "转写文本")}{" "}
          {!partial && language && <small>{language}</small>}
        </h2>
        <div className="row">
          {(!follow || current) && (
            <Icon
              label={t("Follow playback", "跟随播放")}
              onClick={() => {
                setFollow(true)
                only(undefined)
              }}
            >
              <ArrowDown />
            </Icon>
          )}
          {!text && !partial && !!segments.length && (
            <Icon label={analyzeLabel} disabled={busy} onClick={analyze}>
              <RefreshCw />
            </Icon>
          )}
          {!partial && (!!text || !!segments.length) && command}
          <Icon label={t("Speaker settings", "说话人设置")} onClick={speakers}>
            <UsersRound />
          </Icon>
        </div>
      </header>
      {!text && !segments.length ? (
        <div className="notext">
          <AudioLines />
          <h3>
            {busy
              ? local
                ? t(
                    "Identifying speakers on this device…",
                    "正在本机区分说话人…",
                  )
                : t("Transcribing…", "正在转写…")
              : t("Audio saved locally", "音频已在本机保存")}
          </h3>
          {!busy && <QuickProfile kind="speech" profiles={prefs.speech} />}
          <p>
            {busy
              ? local
                ? t("Speaker analysis works offline.", "离线即可区分说话人。")
                : r.job?.model
              : ready
                ? prefs.speech[0].name +
                  " · " +
                  prefs.speech[0].url +
                  " · " +
                  prefs.speech[0]?.model
                : t(
                    "Connect a speech API to turn this recording into text.",
                    "连接语音 API 将录音转换为文字。",
                  )}
          </p>
          {!busy && (
            <>
              <div className="row">
                {command}
                {prefs.diarization && (
                  <button onClick={analyze}>
                    <UsersRound />
                    {analyzeLabel}
                  </button>
                )}
              </div>
              {prefs.diarization && (
                <small>
                  {t("Speaker analysis works offline.", "离线即可区分说话人。")}
                </small>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {groups.size > 0 && (
            <div className="speakerBar">
              <button
                className={!current ? "active" : ""}
                onClick={() => only(undefined)}
              >
                {t("All", "全部")} · {groups.size}
              </button>
              {[...groups].map(([name, info]) => (
                <button
                  key={name}
                  data-color={info.color}
                  title={name}
                  className={name === current ? "active" : ""}
                  aria-pressed={name === current}
                  onClick={() => only(name === current ? undefined : name)}
                >
                  <i />
                  {name}
                  <small>{clock(info.seconds)}</small>
                </button>
              ))}
            </div>
          )}
          <div
            className="turns"
            ref={panel}
            onWheel={() => {
              if (segments.length) setFollow(false)
            }}
          >
            {segments.length ? (
              segments.map((s, i) =>
                current && s.speaker !== current ? null : (
                  <article
                    key={i}
                    data-color={groups.get(s.speaker ?? "")?.color}
                    data-active={i === active}
                  >
                    <button
                      className="stamp"
                      title={
                        (s.approximate
                          ? t("Estimated timing · ", "估算时间 · ")
                          : "") +
                        clock(s.start) +
                        " – " +
                        clock(s.end)
                      }
                      onClick={() => {
                        seek(s.start)
                        setFollow(true)
                      }}
                    >
                      {s.approximate && (
                        <span aria-label={t("Approximate timing", "估算时间")}>
                          ≈
                        </span>
                      )}
                      {clock(s.start)}
                    </button>
                    <div>
                      {s.speaker && (
                        <button
                          className="speaker"
                          disabled={busy}
                          title={t("Rename speaker", "重命名说话人")}
                          onClick={() => {
                            only(undefined)
                            rename(s.speaker!)
                          }}
                        >
                          <i />
                          {s.speaker}
                        </button>
                      )}
                      {s.text ? (
                        <p>{s.text}</p>
                      ) : (
                        <button
                          className="plain audition"
                          onClick={() => seek(s.start)}
                        >
                          <Play />
                          {t("Play turn", "播放片段")} ·{" "}
                          {clock(s.end - s.start)}
                        </button>
                      )}
                    </div>
                  </article>
                ),
              )
            ) : (
              <p className="plainText">{text}</p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
