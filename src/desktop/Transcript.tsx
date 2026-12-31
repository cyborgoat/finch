import { VoiceForm } from "./Voices"
import { Identify, RetrySegment } from "./SegmentActions"
import { pausePlayback } from "./Player"
import { labels } from "./labels"
import { TranscriptTurn, type TurnPopup } from "./Turn"
import { TurnMenu } from "./TurnMenu"
import type { PlaybackRequest } from "./Player"
import { Variants } from "./Variants"
import { TranscriptSelection, type ChatRequest } from "./TranscriptSelection"
import { TranscriptField, type TranscriptEditor } from "./TranscriptEditor"
import { nearestTurn, speakerGroups, displayTurns } from "./transcriptTimeline"
import { SideField, type SideEditor } from "./SideNotes"
import { QuickProfile } from "./Profiles"
import {
  useCallback,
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
  LocateFixed,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Feather,
  SpellCheck,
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
  activeProfile,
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
  active,
  playing,
  clip,
  seek,
  run,
  setup,
  speakers,
  speechSettings,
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
  active: number
  playing: boolean
  clip?: PlaybackRequest
  seek: (at: number, end?: number) => void
  run: () => void
  setup: () => void
  speakers: () => void
  speechSettings: () => void
}) {
  const [action, showAction] = useState<{
    record: RecordingData
    first: number
    last: number
    mode: "voice" | "identify" | "retry"
  }>()
  const dismiss = () => {
    pausePlayback()
    showAction(undefined)
  }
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
  const [menu, setMenu] = useState<{ popup: TurnPopup; source: Segment[] }>()
  const popup = menu?.source === segments ? menu.popup : undefined
  const openPopup = useCallback(
    (popup?: TurnPopup) => {
      setMenu((previous) =>
        popup && previous?.popup.anchor !== popup.anchor
          ? { popup, source: segments }
          : undefined,
      )
    },
    [segments],
  )
  const [colors, setColors] = useState(
    () =>
      new Map(
        Array.from(speakerGroups(segments), ([name, g]) => [name, g.color]),
      ),
  )
  const groups = useMemo(() => {
    const groups = speakerGroups(segments)
    for (const [name, g] of groups) g.color = colors.get(name) ?? g.color
    return groups
  }, [segments, colors])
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
  const draftRow = side.draft?.row
  const turns = useMemo(
    () =>
      displayTurns(
        segments,
        (i) =>
          (!current || segments[i].speaker === current) &&
          (!annotated || notes.has(i) || draftRow === i),
      ),
    [segments, current, annotated, notes, draftRow],
  )
  useLayoutEffect(() => {
    if (
      popup ||
      !follow ||
      active < 0 ||
      current ||
      query ||
      annotated ||
      side.draft ||
      editing
    )
      return
    // Wait for the full list after filters clear. Center speech, excluding
    // expanded timestamps, side notes and the rest of the speaker turn.
    const frame = requestAnimationFrame(() => {
      const pane = panel.current
      const anchor = pane?.querySelector<HTMLElement>("[data-active=true]")
      if (!pane || !anchor) return
      const text = anchor.querySelector("[data-transcript-text]") ?? anchor
      const bounds = text.getBoundingClientRect()
      const offset =
        bounds.top -
        pane.getBoundingClientRect().top +
        (bounds.height - pane.clientHeight) / 2
      if (Math.abs(offset) > 1) pane.scrollTop += offset
    })
    return () => cancelAnimationFrame(frame)
  }, [active, follow, current, query, annotated, side.draft, editing, popup])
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
    if ("at" in reveal) {
      setFollow(!(current || annotated || query || editing || side.draft))
    } else {
      setFollow(false)
      setFilter(undefined)
      showNotes("query" in reveal && !!reveal.side)
      setIncludeVariants(false)
      setSearch("query" in reveal ? reveal.query : null)
      setCursor(0)
    }
  }
  // Reopening Transcript should follow the current time, not an old scrub.
  const lastTarget = useRef<TranscriptTarget | undefined>(
    reveal && "at" in reveal ? reveal : undefined,
  )
  useLayoutEffect(() => {
    if (!reveal || reveal === lastTarget.current) return
    lastTarget.current = reveal
    if (
      "at" in reveal &&
      (current || annotated || query || editing || side.draft)
    )
      return
    if ("query" in reveal) {
      const hits = Array.from(
        panel.current?.querySelectorAll("mark[data-hit]") ?? [],
      )
      const index = hits.findIndex((hit) => {
        if (reveal.side)
          return (
            hit.closest<HTMLElement>(".sideRead") &&
            hit.closest<HTMLElement>("[data-side-id]")?.dataset.sideId ===
              reveal.side
          )
        return (
          hit.closest("[data-transcript-text]") &&
          hit.closest<HTMLElement>("[data-row]")?.dataset.row ===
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
  }, [reveal, segments, current, annotated, query, editing, side.draft])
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
  const speakerDisabled =
    partial || busy || !!editing || !!side.draft || corrections.saving
  // Most turns have no annotations. Keep the plain turns memoized during playback.
  const parentRows = useMemo(() => {
    const parents: number[] = []
    for (const turn of turns) {
      for (let i = turn.first; i <= turn.last; i++) parents[i] = turn.first
    }
    return parents
  }, [turns])
  const extras = new Map<
    number,
    Map<number, { before?: ReactNode; after: ReactNode; sideId?: string }>
  >()
  if (!partial) {
    const affected = new Set([
      ...notes.keys(),
      ...Object.keys(r.transcript.originals ?? {}).map((k) => Number(k) - 1),
    ])
    if (draftRow != null) affected.add(draftRow)
    if (editing?.target.row != null) affected.add(editing.target.row)
    for (const i of affected) {
      const parent = parentRows[i]
      if (parent === undefined) continue
      const extra = extras.get(parent) ?? new Map()
      const note = notes.get(i)
      extra.set(i, {
        sideId: note?.id,
        before:
          editing?.target.row === i ? (
            <TranscriptField editor={corrections} />
          ) : undefined,
        after: (
          <>
            {editing?.target.row !== i && original(i + 1)}
            <SideField
              editor={side}
              note={note}
              showFull={annotated}
              editing={draftRow === i}
              edit={() => editRow(i)}
              highlight={lines.get(-1 - i)}
            />
          </>
        ),
      })
      extras.set(parent, extra)
    }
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
      {action?.mode === "voice" && (
        <VoiceForm
          prefs={prefs}
          close={dismiss}
          clip={{
            record: action.record,
            start: action.record.transcript.segments[action.first].start,
            end: action.record.transcript.segments[action.last].end,
            name: groups.get(
              action.record.transcript.segments[action.first].speaker ?? "",
            )?.named
              ? (action.record.transcript.segments[action.first].speaker ??
                undefined)
              : undefined,
          }}
        />
      )}
      {action?.mode === "identify" && (
        <Identify record={action.record} close={dismiss} seek={seek} />
      )}
      {action?.mode === "retry" && (
        <RetrySegment
          record={action.record}
          row={action.first}
          prefs={prefs}
          editor={corrections}
          close={dismiss}
          seek={seek}
        />
      )}
      {popup && (
        <TurnMenu
          popup={popup}
          record={r}
          segments={segments}
          names={groups}
          disabled={speakerDisabled}
          editable={editable && !editing && !side.draft}
          active={active}
          close={() => openPopup(undefined)}
          changed={(old, name, all) => {
            setColors((previous) => {
              const next = new Map(previous)
              for (const [label, g] of groups) next.set(label, g.color)
              if (!next.has(name))
                next.set(
                  name,
                  all && old ? (next.get(old) ?? 0) : next.size % 6,
                )
              return next
            })
            if (all && current === old) only(name)
          }}
          voice={(first, last) => {
            pausePlayback()
            showAction({ record: r, first, last, mode: "voice" })
          }}
          identify={
            prefs.voices?.some((v) => v.enabled)
              ? () =>
                  showAction({ record: r, first: 0, last: 0, mode: "identify" })
              : undefined
          }
          retry={(first) => {
            if (!speech) {
              speechSettings()
              return
            }
            showAction({ record: r, first, last: first, mode: "retry" })
          }}
          edit={startEdit}
          annotate={editRow}
          seek={seek}
          settings={speakers}
        />
      )}
      <header>
        {partial && <h2>{t("Live preview", "实时预览")}</h2>}
        {editable && !editing && !side.draft && (
          <div className="reviewActions">
            <button onClick={summary}>
              <Feather />
              {t("Generate summary", "生成摘要")}
            </button>
            <button onClick={() => ask({ id: r.id, proofread: true })}>
              <SpellCheck />
              {t(...labels.checkSpelling)}
            </button>
          </div>
        )}
        <div className="row">
          {!partial && language && <small>{language}</small>}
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
          {(!follow || current || query || annotated) && !!segments.length && (
            <button
              className="primary followPlayback"
              disabled={!!editing || !!side.draft}
              onClick={() => {
                setFollow(true)
                showNotes(false)
                only(undefined)
                setSearch(null)
                setIncludeVariants(false)
                openPopup()
              }}
            >
              <LocateFixed />
              {t(...labels.followPlayback)}
            </button>
          )}
          {!partial && !text && !!segments.length && command}
          <button
            className="plain"
            onClick={(e) =>
              groups.size
                ? openPopup({
                    mode: "manage",
                    anchor: e.currentTarget,
                    first: 0,
                    last: 0,
                  })
                : speakers()
            }
          >
            <UsersRound />
            {t("Speakers", "说话人")}
            {groups.size > 0 && <ChevronDown />}
          </button>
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
          {busy && !local && r.job?.model && <p>{r.job.model}</p>}
          {!busy && command}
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
            onTouchMove={() => setFollow(false)}
            onPointerDown={(e) => {
              if (
                e.target === e.currentTarget &&
                e.clientX >=
                  e.currentTarget.getBoundingClientRect().left +
                    e.currentTarget.clientWidth
              )
                setFollow(false)
            }}
            onKeyDown={(e) => {
              if (
                [
                  "PageUp",
                  "PageDown",
                  "Home",
                  "End",
                  "ArrowUp",
                  "ArrowDown",
                ].includes(e.key)
              )
                setFollow(false)
            }}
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
                  <Play />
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
              ? turns.map((turn) => {
                  const { first, last } = turn
                  const here = active >= first && active <= last
                  const previewing =
                    clip &&
                    clip.at >= segments[first].start &&
                    clip.at < turn.end
                  return (
                    <TranscriptTurn
                      key={first}
                      turn={turn}
                      segments={segments}
                      active={here ? active : -1}
                      playing={playing && (clip ? !!previewing : here)}
                      clip={previewing ? clip : undefined}
                      color={groups.get(segments[first].speaker ?? "")?.color}
                      lines={lines}
                      extra={extras.get(first)}
                      disabled={speakerDisabled}
                      open={openPopup}
                      seek={seek}
                    />
                  )
                })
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
