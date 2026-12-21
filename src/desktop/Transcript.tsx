import { QuickProfile } from "./Profiles"
import { useEffect, useRef, useState, useMemo, type ReactNode } from "react"
import {
  AudioLines,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  RefreshCw,
  Settings2,
  UsersRound,
  Play,
} from "lucide-react"
import {
  type RecordingData,
  type Segment,
  activeProfile,
  connectionWarning,
  clock,
  useText,
  type Settings,
} from "./api"
import { Icon } from "./controls"

// Match only visible lines. Keep the source text intact for copying and export.
function findText(
  segments: Segment[],
  text: string,
  speaker: string | undefined,
  query: string,
  cursor: number,
) {
  const lines = new Map<number, ReactNode[]>()
  let count = 0
  if (!query) return { lines, count }
  const literal = query.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")
  const pattern = new RegExp(literal, "giu")
  function highlight(value: string, index: number) {
    const parts: ReactNode[] = []
    let start = 0
    for (const match of value.matchAll(pattern)) {
      parts.push(value.slice(start, match.index))
      parts.push(
        <mark key={count} aria-current={cursor === count}>
          {match[0]}
        </mark>,
      )
      count++
      start = match.index + match[0].length
    }
    if (parts.length) lines.set(index, [...parts, value.slice(start)])
  }
  if (!segments.length) highlight(text, 0)
  segments.forEach((s, i) => {
    if (!speaker || s.speaker === speaker) highlight(s.text, i)
  })
  return { lines, count }
}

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
  seek: (at: number, end?: number) => void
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
  const [filter, setFilter] = useState<string>()
  const [search, setSearch] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const toggle = useRef<HTMLButtonElement>(null)
  const query = search?.trim() ?? ""
  function only(speaker?: string) {
    setFilter(speaker)
    setCursor(0)
  }
  function closeSearch() {
    setSearch(null)
    setCursor(0)
    toggle.current?.focus()
  }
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
  const { lines, count } = useMemo(
    () => findText(segments, text, current, query, cursor),
    [segments, text, current, query, cursor],
  )
  if (cursor && cursor >= count) setCursor(0)
  function move(step: number) {
    if (count) setCursor((cursor + step + count) % count)
  }
  useEffect(() => {
    if (query)
      panel.current
        ?.querySelector('mark[aria-current="true"]')
        ?.scrollIntoView({ block: "nearest" })
  }, [query, cursor, current, count])
  const active = segments.findIndex((s) => s.start <= time && s.end > time)
  useEffect(() => {
    if (!follow || active < 0 || current || query) return
    panel.current
      ?.querySelector<HTMLElement>("[data-active=true]")
      ?.scrollIntoView({ block: "nearest" })
  }, [active, follow, current, query])
  const canFind = partial || !!text
  const findLabel = t("Find in transcript", "在转写中查找")
  const speech = activeProfile(prefs.speech)?.profile
  const warning = speech && connectionWarning(speech, t)
  const busy = r.job?.status === "running"
  const local = r.job?.stage === "speakers"
  const command = (
    <button
      disabled={busy}
      className={text || segments.length ? "plain" : "primary"}
      onClick={speech ? run : setup}
    >
      {speech ? text ? <RefreshCw /> : <AudioLines /> : <Settings2 />}
      {speech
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
          {canFind && (
            <button
              ref={toggle}
              className="icon"
              aria-label={findLabel}
              title={findLabel}
              aria-expanded={search !== null}
              onClick={() => (search === null ? setSearch("") : closeSearch())}
            >
              <Search />
            </button>
          )}
          {(!follow || current) && (
            <Icon
              label={t("Follow playback", "跟随播放")}
              onClick={() => {
                setFollow(true)
                only(undefined)
                setSearch(null)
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
      {!busy && warning && (
        <small className="danger transportWarning">{warning}</small>
      )}
      {canFind && search !== null && (
        <div
          role="search"
          aria-label={findLabel}
          className="search transcriptFind"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === "Escape") closeSearch()
            if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
              e.preventDefault()
              move(e.shiftKey ? -1 : 1)
            }
          }}
        >
          <Search />
          <input
            autoFocus
            aria-label={findLabel}
            placeholder={findLabel}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setCursor(0)
            }}
          />
          <span role="status">
            {query &&
              (count
                ? cursor + 1 + " / " + count
                : t("No matches", "无匹配项"))}
          </span>
          <Icon
            label={t("Previous match", "上一个匹配项")}
            disabled={!count}
            onClick={() => move(-1)}
          >
            <ChevronUp />
          </Icon>
          <Icon
            label={t("Next match", "下一个匹配项")}
            disabled={!count}
            onClick={() => move(1)}
          >
            <ChevronDown />
          </Icon>
          <Icon label={t("Close search", "关闭查找")} onClick={closeSearch}>
            <X />
          </Icon>
        </div>
      )}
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
              : speech
                ? speech.name + " · " + speech.url + " · " + speech.model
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
                        <p>{lines.get(i) ?? s.text}</p>
                      ) : (
                        <button
                          className="plain audition"
                          onClick={() => seek(s.start, s.end)}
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
              <p className="plainText">{lines.get(0) ?? text}</p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
