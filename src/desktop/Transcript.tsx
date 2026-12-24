import { Variants } from "./Variants"
import { TranscriptSelection, type ChatRequest } from "./TranscriptSelection"
import { TranscriptField, type TranscriptEditor } from "./TranscriptEditor"
import { nearestTurn, speakerGroups } from "./transcriptTimeline"
import { SideField, type SideEditor } from "./SideNotes"
import { QuickProfile } from "./Profiles"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
} from "react"
import {
  Pencil,
  AudioLines,
  StickyNote,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Feather,
  SpellCheck,
  MessageCircle,
  History,
  Settings2,
  UsersRound,
  Play,
} from "lucide-react"
import {
  type RecordingData,
  type TranscriptHit,
  call,
  report,
  type Segment,
  type SideNote,
  mod,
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
  hits: TranscriptHit[] | undefined,
  notes: Map<number, SideNote>,
  annotated: boolean,
  detached: SideNote[],
) {
  const lines = new Map<number, ReactNode[]>()
  let count = 0
  const markers: number[] = []
  let similar = 0
  if (!query) return { lines, count, markers, similar }
  const byLine = new Map<number, TranscriptHit[]>()
  for (const hit of hits ?? []) {
    if (hit.category === "exact") continue
    const row = hit.id === 0 ? 0 : hit.id - 1
    const list = byLine.get(row) ?? []
    list.push(hit)
    byLine.set(row, list)
  }
  const literal = query.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")
  const pattern = new RegExp(literal, "giu")
  function highlight(value: string, index: number) {
    const parts: ReactNode[] = []
    let start = 0
    const candidates = byLine.get(index) ?? []
    let offset = 0
    function append(at: number, end: number, approximate: boolean) {
      if (at < start || end > value.length) return
      parts.push(value.slice(start, at))
      parts.push(
        <mark
          key={count}
          data-hit={count}
          className={approximate ? "similarMatch" : undefined}
        >
          {value.slice(at, end)}
        </mark>,
      )
      count++
      if (approximate) similar++
      start = end
    }
    // Literal matches take precedence even inside a longer proposed variant.
    function before(until: number) {
      while (offset < candidates.length && candidates[offset].start < until) {
        const hit = candidates[offset++]
        if (hit.start + hit.length <= until)
          append(hit.start, hit.start + hit.length, true)
      }
    }
    for (const match of value.matchAll(pattern)) {
      before(match.index)
      append(match.index, match.index + match[0].length, false)
    }
    before(value.length)
    if (parts.length) {
      lines.set(index, [...parts, value.slice(start)])
      const segment = segments[index < 0 ? -index - 1 : index]
      if (segment) markers.push(segment.start)
    }
  }
  detached.forEach((n, i) => highlight(n.body, segments.length + i + 1))
  if (!segments.length && !annotated) highlight(text, 0)
  segments.forEach((s, i) => {
    if (speaker && s.speaker !== speaker) return
    const n = notes.get(i)
    if (!annotated || n) highlight(s.text, i)
    if (n) highlight(n.body, -1 - i)
  })
  return { lines, count, markers, similar }
}

export type TranscriptTarget =
  | { row: number }
  | { at: number }
  | { query: string; side?: string; row?: number }

export function Transcript({
  corrections,
  ask,
  summary,
  mark,
  side,
  reveal,
  preview,
  r,
  prefs,
  time,
  seek,
  rename,
  run,
  setup,
  speakers,
}: {
  ask: (request: ChatRequest) => void
  summary: () => void
  mark: (times: number[]) => void
  corrections: TranscriptEditor
  side: SideEditor
  reveal?: TranscriptTarget
  preview?: Segment[]
  r: RecordingData
  prefs: Settings
  time: number
  seek: (at: number, end?: number) => void
  rename: (v: string) => void
  run: () => void
  setup: () => void
  speakers: () => void
}) {
  const editing = corrections.draft
  const partial = !!preview?.length
  const { text, language } = r.transcript
  const segments = partial ? preview : r.transcript.segments
  const t = useText()
  const panel = useRef<HTMLDivElement>(null)
  const [onlyNotes, showNotes] = useState(false)
  const annotated = onlyNotes && !partial && !!r.side_notes.length
  const notes = useMemo(
    () =>
      new Map(
        partial
          ? []
          : r.side_notes.flatMap((n) =>
              n.row === null ? [] : [[n.row, n] as const],
            ),
      ),
    [partial, r.side_notes],
  )
  const detached = useMemo(
    () => (partial ? [] : r.side_notes.filter((n) => n.row === null)),
    [partial, r.side_notes],
  )
  const [follow, setFollow] = useState(true)
  const [filter, setFilter] = useState<string>()
  const [search, setSearch] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const toggle = useRef<HTMLButtonElement>(null)
  const query = search?.trim() ?? ""
  const [includeVariants, setIncludeVariants] = useState(false)
  const [found, setFound] = useState<{
    id: string
    query: string
    transcript: RecordingData["transcript"]
    hits: TranscriptHit[]
  }>()
  const expand =
    includeVariants && !partial && query.length > 0 && query.length <= 100
  const hits =
    expand &&
    found?.id === r.id &&
    found.query === query &&
    found.transcript === r.transcript
      ? found.hits
      : undefined
  useEffect(() => {
    if (!expand) return
    let cancelled = false
    const timer = setTimeout(() => {
      void call("search_transcript", { id: r.id, query })
        .then((hits) => {
          if (!cancelled)
            setFound({ id: r.id, query, transcript: r.transcript, hits })
        })
        .catch((error) => {
          if (!cancelled) report(error)
        })
    }, 180)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [expand, r.id, r.transcript, query])
  function only(speaker?: string) {
    setFilter(speaker)
    setCursor(0)
  }
  function closeSearch() {
    setSearch(null)
    setIncludeVariants(false)
    setCursor(0)
    toggle.current?.focus()
  }
  const groups = useMemo(() => speakerGroups(segments), [segments])
  const current = filter && groups.has(filter) ? filter : undefined
  const { lines, count, markers, similar } = useMemo(
    () =>
      findText(
        segments,
        text,
        current,
        query,
        hits,
        notes,
        annotated,
        detached,
      ),
    [segments, text, current, query, hits, notes, annotated, detached],
  )
  useEffect(() => {
    mark(markers)
    return () => mark([])
  }, [markers, mark])
  if (cursor && cursor >= count) setCursor(0)
  function move(step: number) {
    if (count) setCursor((cursor + step + count) % count)
  }
  useLayoutEffect(() => {
    const active = panel.current?.querySelector<HTMLElement>(
      '[data-hit="' + cursor + '"]',
    )
    if (!active) return
    active.setAttribute("aria-current", "true")
    active.scrollIntoView({ block: "nearest" })
    return () => active.removeAttribute("aria-current")
  }, [lines, cursor, editing])
  const active = segments.findIndex((s) => s.start <= time && s.end > time)
  useEffect(() => {
    if (
      !follow ||
      active < 0 ||
      current ||
      query ||
      annotated ||
      side.draft ||
      editing
    )
      return
    panel.current
      ?.querySelector<HTMLElement>("[data-active=true]")
      ?.scrollIntoView({ block: "nearest" })
  }, [active, follow, current, query, annotated, side.draft, editing])
  const canFind = partial || !!text || !!r.side_notes.length
  function editRow(row: number) {
    setFollow(false)
    if (side.draft?.row !== row)
      void corrections
        .close()
        .then((ok) => ok && void side.open(r, row, notes.get(row)))
  }
  const [revealed, markRevealed] = useState<typeof reveal>()
  if (reveal && revealed !== reveal) {
    markRevealed(reveal)
    setFollow("at" in reveal)
    setFilter(undefined)
    showNotes("query" in reveal && !!reveal.side)
    setIncludeVariants(false)
    setSearch("query" in reveal ? reveal.query : null)
    setCursor(0)
  }
  // Reopening Transcript should follow the current time, not an old scrub.
  const lastTarget = useRef<TranscriptTarget | undefined>(
    reveal && "at" in reveal ? reveal : undefined,
  )
  useLayoutEffect(() => {
    if (!reveal || reveal === lastTarget.current) return
    lastTarget.current = reveal
    if ("query" in reveal) {
      const hits = Array.from(
        panel.current?.querySelectorAll("mark[data-hit]") ?? [],
      )
      const index = hits.findIndex((hit) => {
        if (reveal.side)
          return (
            hit.closest<HTMLElement>(".sideRead") &&
            hit.closest<HTMLElement>("article")?.dataset.sideId === reveal.side
          )
        return (
          hit.closest("[data-transcript-text]") &&
          hit.closest<HTMLElement>("article")?.dataset.row ===
            reveal.row?.toString()
        )
      })
      const cursor = Math.max(0, index)
      if (cursor) setCursor(cursor)
      hits[cursor]?.scrollIntoView({ block: "center" })
      return
    }
    const row = "row" in reveal ? reveal.row : nearestTurn(segments, reveal.at)
    panel.current
      ?.querySelector<HTMLElement>('[data-row="' + row + '"]')
      ?.scrollIntoView({ block: "center" })
  }, [reveal, segments])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key.toLowerCase() !== "m" ||
        !e.shiftKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.repeat ||
        partial ||
        document.querySelector("dialog[open]")
      )
        return
      const row = (e.target as HTMLElement)
        .closest("[data-row]")
        ?.getAttribute("data-row")
      const index = row == null ? active : Number(row)
      if (index < 0 || !segments[index]) return
      e.preventDefault()
      only(undefined)
      showNotes(false)
      editRow(index)
      requestAnimationFrame(() =>
        panel.current
          ?.querySelector("textarea")
          ?.scrollIntoView({ block: "nearest" }),
      )
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  const findLabel = t("Find in transcript", "在转写中查找")
  useEffect(() => {
    function open() {
      setSearch((value) => value ?? "")
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLInputElement>(".transcriptFind input")
          ?.select(),
      )
    }
    window.addEventListener("finch-find", open)
    return () => window.removeEventListener("finch-find", open)
  }, [])
  const speech = activeProfile(prefs.speech)?.profile
  const warning = speech && connectionWarning(speech, t)
  const busy = r.job?.status === "running"
  const editable = !partial && !busy && !!text.trim() && !corrections.saving
  function startEdit(row?: number, range?: [number, number]) {
    if (!editable) return
    setFollow(false)
    void corrections.open(r, row, range)
  }
  function original(key: number) {
    const value = r.transcript.originals?.[key]
    return (
      value &&
      !partial && (
        <details className="originalText">
          <summary>
            <History />
            {t("Edited · Show original", "已更正 · 查看原文")}
          </summary>
          <p>{value}</p>
        </details>
      )
    )
  }
  function pencil(row?: number) {
    return (
      <Icon
        label={t("Edit transcript", "编辑转写")}
        onClick={() => startEdit(row)}
      >
        <Pencil />
      </Icon>
    )
  }
  const local = r.job?.stage === "speakers"
  const command = (
    <button
      disabled={busy}
      className={text || segments.length ? "plain" : "primary"}
      onClick={speech ? run : setup}
    >
      {speech ? <AudioLines /> : <Settings2 />}
      {speech
        ? t("Transcribe", "转写")
        : t("Set up speech model", "配置语音识别模型")}
    </button>
  )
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
          {!partial && r.side_notes.length > 0 && (
            <button
              className={"plain" + (annotated ? " active" : "")}
              disabled={!!editing}
              aria-pressed={annotated}
              title={t("Show only side notes", "仅显示旁注")}
              onClick={() => {
                showNotes(!annotated)
                only(undefined)
                setFollow(false)
              }}
            >
              <StickyNote />
              {t("Side notes", "旁注")} · {r.side_notes.length}
            </button>
          )}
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
                showNotes(false)
                only(undefined)
                setSearch(null)
              }}
            >
              <ArrowDown />
            </Icon>
          )}
          {!partial && !text && !!segments.length && command}
          <Icon label={t("Speaker settings", "说话人设置")} onClick={speakers}>
            <UsersRound />
          </Icon>
        </div>
      </header>
      {corrections.variants?.id === r.id && (
        <Variants
          key={r.id}
          record={r}
          editor={corrections}
          seek={seek}
          reveal={(row) =>
            panel.current
              ?.querySelector<HTMLElement>('[data-row="' + row + '"]')
              ?.scrollIntoView({ block: "center" })
          }
        />
      )}
      {editable && !editing && !side.draft && (
        <>
          <TranscriptSelection
            panel={panel}
            record={r}
            ask={ask}
            edit={startEdit}
            variants={(before) =>
              corrections.setVariants({ id: r.id, before, preferred: before })
            }
            annotate={editRow}
          />
          <div className="reviewActions">
            <button onClick={summary}>
              <Feather />
              {t("Generate summary", "生成摘要")}
            </button>
            <button onClick={() => ask({ id: r.id, proofread: true })}>
              <SpellCheck />
              {t("Check spelling", "检查拼写")}
            </button>
            <button onClick={() => ask({ id: r.id })}>
              <MessageCircle />
              {t("Ask Finch", "问 Finch")}
            </button>
          </div>
        </>
      )}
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
          {!partial && !!text && (
            <button
              className="findVariantsToggle"
              aria-pressed={includeVariants}
              onClick={() => {
                setIncludeVariants(!includeVariants)
                setCursor(0)
              }}
            >
              {t("Include variants", "包含变体")}
            </button>
          )}
          <span role="status">
            {query &&
              (count
                ? cursor +
                  1 +
                  " / " +
                  count +
                  (similar
                    ? t(
                        " · " + similar + " similar",
                        " · " + similar + " 个相似",
                      )
                    : "")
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
      {!text && !segments.length && !annotated ? (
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
          {!busy && command}
          {!busy && speech && prefs.diarization && (
            <small>
              {t(
                "Speakers are identified automatically on this device.",
                "转写时会自动在本机区分说话人。",
              )}
            </small>
          )}
        </div>
      ) : (
        <>
          {groups.size > 0 && (
            <div className="speakerBar" inert={!!editing}>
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
            {detached.map((n, i) => (
              <article key={n.id} className="detachedNote" data-side-id={n.id}>
                <button
                  className="stamp"
                  disabled={n.replaced}
                  onClick={() => seek(n.start)}
                >
                  {clock(n.start)}
                </button>
                <div className="turnText">
                  <small>
                    {n.replaced
                      ? t("Original audio replaced", "原音频已替换")
                      : t(
                          "Original segment changed · Review",
                          "原片段已更改 · 请核对",
                        )}
                  </small>
                  <p>{n.quote}</p>
                  <SideField
                    editor={side}
                    note={n}
                    showFull={annotated}
                    editing={side.draft?.previous?.id === n.id}
                    edit={() =>
                      void corrections
                        .close()
                        .then((ok) => ok && void side.open(r, undefined, n))
                    }
                    highlight={lines.get(segments.length + i + 1)}
                  />
                </div>
              </article>
            ))}
            {segments.length
              ? segments.map((s, i) =>
                  (current && s.speaker !== current) ||
                  (annotated &&
                    !notes.has(i) &&
                    side.draft?.row !== i) ? null : (
                    <article
                      key={i}
                      data-row={i}
                      data-side-id={notes.get(i)?.id}
                      data-color={groups.get(s.speaker ?? "")?.color}
                      data-active={i === active}
                      aria-current={i === active ? "time" : undefined}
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
                        {clock(s.start)}
                      </button>
                      <div className="turnText">
                        {s.speaker && (
                          <button
                            className="speaker"
                            disabled={busy || !!editing}
                            title={t("Rename speaker", "重命名说话人")}
                            onClick={() => {
                              only(undefined)
                              rename(s.speaker!)
                            }}
                          >
                            <i />
                            {s.speaker}
                            <Pencil className="renameHint" />
                          </button>
                        )}
                        {editing?.target.row === i ? (
                          <TranscriptField editor={corrections} />
                        ) : s.text ? (
                          <>
                            <p data-transcript-text>{lines.get(i) ?? s.text}</p>
                            {original(i + 1)}
                          </>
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
                        {!partial && (
                          <SideField
                            editor={side}
                            note={notes.get(i)}
                            showFull={annotated}
                            editing={side.draft?.row === i}
                            edit={() => editRow(i)}
                            highlight={lines.get(-1 - i)}
                          />
                        )}
                      </div>
                      {editable && s.text.trim() && !editing && pencil(i)}
                      {!editing &&
                        !partial &&
                        !notes.has(i) &&
                        side.draft?.row !== i && (
                          <Icon
                            label={
                              t("Add side note", "添加旁注") +
                              " · " +
                              mod +
                              "Shift+M"
                            }
                            onClick={() => editRow(i)}
                          >
                            <StickyNote />
                          </Icon>
                        )}
                    </article>
                  ),
                )
              : !annotated &&
                (editing ? (
                  <TranscriptField editor={corrections} />
                ) : (
                  <article>
                    <div className="turnText">
                      <p className="plainText" data-transcript-text>
                        {lines.get(0) ?? text}
                      </p>
                      {original(0)}
                    </div>
                    {editable && pencil()}
                  </article>
                ))}
          </div>
        </>
      )}
    </section>
  )
}
