import { activeSegment } from "./transcriptTimeline"
import { notePreview } from "./notePreview"
import type { ChatRequest } from "./TranscriptSelection"
import { saveTabs } from "./chatTabs"
import { JobProgress } from "./Progress"
import { createRoot } from "react-dom/client"
import {
  useState,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useCallback,
  type CSSProperties,
} from "react"
import {
  QueryClientProvider,
  useQuery,
  useMutationState,
} from "@tanstack/react-query"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { confirm, save } from "@tauri-apps/plugin-dialog"
import { Toaster, toast } from "sonner"
import {
  AudioLines,
  ArrowUpFromLine,
  Pin,
  PinOff,
  RefreshCw,
  Download,
  Ellipsis,
  FileUp,
  LoaderCircle,
  Mic,
  NotebookPen,
  MessageCircle,
  TextAlignStart,
  PanelLeft,
  Pencil,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react"
import {
  activeProfile,
  client,
  call,
  clock,
  refresh,
  providerMessage,
  report,
  useText,
  Locale,
  mod,
  type Job,
  type Segment,
  type Tab,
  type Settings,
  type Summary,
  type LibraryHit,
  type RecordingData,
} from "./api"
import { Icon, Divider, Menu, Rename, Picker } from "./controls"
import { Capture, type Action } from "./Capture"
import { FloatingRecorder } from "./FloatingRecorder"
import { Player, EditAudio, type PlaybackRequest } from "./Player"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import { Preferences } from "./Settings"
import { FolderSettings, useDataFolder } from "./FolderSettings"
import { Notes, blankNotePage, useDraft, type NotesPage } from "./Notes"
import { lazyPanel, RecordingPanel } from "./RecordingPanel"
import { DockHeader, useAssistant, useDock } from "./Assistant"
import { useTranscriptEditor } from "./TranscriptEditor"
import { useSideEditor } from "./SideNotes"
import { Transcript, type TranscriptTarget } from "./Transcript"
import "./style.css"

const Chat = lazyPanel(
  () => import("./Chat"),
  <div className="center">
    <LoaderCircle className="spin" />
  </div>,
)
type Page = NotesPage | { mode: "transcript" }

function App() {
  const folder = useDataFolder()
  const query = useQuery({
    queryKey: ["settings"],
    queryFn: () => call("settings"),
    enabled: !!folder.data && !folder.data.error,
  })
  const appearance = query.data?.appearance
  useLayoutEffect(() => {
    if (!appearance) return
    const { theme, density, reading_size } = appearance
    const root = document.documentElement
    root.dataset.density = density
    root.dataset.readingSize = reading_size
    const media = matchMedia("(prefers-color-scheme: dark)")
    const sync = () =>
      root.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && media.matches),
      )
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [appearance])

  const language = query.data?.language
  useLayoutEffect(() => {
    if (language) document.documentElement.lang = language
  }, [language])
  if (folder.data?.error)
    return (
      <Locale.Provider
        value={navigator.language.startsWith("zh") ? "zh" : "en"}
      >
        <main className="folderRecovery">
          <FolderSettings />
        </main>
      </Locale.Provider>
    )
  if (folder.error || query.error)
    return (
      <div className="center">
        {String(folder.error || query.error)}{" "}
        <button onClick={() => void (folder.error ? folder : query).refetch()}>
          Retry
        </button>
      </div>
    )
  if (!query.data || !appearance)
    return (
      <div className="center">
        <LoaderCircle className="spin" />
      </div>
    )
  return (
    <Locale.Provider value={query.data.language}>
      {getCurrentWindow().label === "recorder" ? (
        <FloatingRecorder />
      ) : (
        <>
          <Workspace prefs={query.data} />
          <Toaster
            theme={appearance.theme}
            position="bottom-center"
            closeButton
          />
        </>
      )}
    </Locale.Provider>
  )
}
function groupDate(created: number, lang: string) {
  const date = new Date(created),
    now = new Date()
  if (now.toDateString() === date.toDateString())
    return lang === "zh" ? "今天" : "Today"
  now.setDate(now.getDate() - 1)
  if (now.toDateString() === date.toDateString())
    return lang === "zh" ? "昨天" : "Yesterday"
  return date.toLocaleDateString(lang, {
    month: "long",
    day: "numeric",
    year: now.getFullYear() === date.getFullYear() ? undefined : "numeric",
  })
}
type LiveUpdate = {
  id: string
  job: Job
  segments: Segment[]
  replace: boolean
}

function Workspace({ prefs }: { prefs: Settings }) {
  const t = useText()
  const list = useQuery({
    queryKey: ["library"],
    queryFn: () => call("library"),
  })
  const [live, setLive] = useState<Record<string, LiveUpdate>>({})
  const rows = (list.data ?? []).map((row) => {
    const update = live[row.id]
    return update &&
      row.job?.status === "running" &&
      update.job.run_id === row.job.run_id
      ? { ...row, job: update.job }
      : row
  })
  const chats = useMutationState({
    filters: { mutationKey: ["ask-chat"], status: "pending" },
    select: (m) => String(m.options.mutationKey?.[1]),
  })
  const [launches, setLaunches] = useState<Set<string>>(new Set())
  const launchLock = useRef(new Set<string>())
  const [cancelling, setCancelling] = useState<string>()
  async function cancelJob(id: string, job: Job) {
    if (cancelling) return
    setCancelling(job.run_id)
    try {
      const speech = job.kind === "speech" || job.kind === "speakers"
      const confirmed = await confirm(
        speech
          ? t(
              "Cancel processing and discard progress? Your recording and previously saved transcript will be kept.",
              "取消处理并丢弃进度？录音和之前保存的转写将保留。",
            )
          : t(
              "Cancel generation and discard its saved steps? Existing notes will be kept.",
              "取消生成并丢弃已保存的生成步骤？现有笔记将保留。",
            ),
        {
          kind: "warning",
          okLabel: t("Cancel and discard", "取消并丢弃"),
          cancelLabel: t("Keep processing", "继续处理"),
        },
      )
      if (confirmed) await call("cancel", { id, runId: job.run_id })
    } finally {
      setCancelling(undefined)
    }
  }
  const hasJobs =
    chats.length > 0 ||
    launches.size > 0 ||
    rows.some((row) => row.job?.status === "running")
  const [selected, select] = useState(""),
    [query, search] = useState("")
  const [filter, setFilter] = useState("all")
  const [term, setTerm] = useState("")
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 200)
    return () => clearTimeout(timer)
  }, [query])
  const matches = useQuery({
    queryKey: ["library-search", term],
    queryFn: () => call("search_library", { query: term }),
    enabled: !!term && term === query.trim(),
    gcTime: 0,
  })
  const results = term === query.trim() ? matches.data : undefined
  const id = rows.some((r) => r.id === selected) ? selected : rows[0]?.id
  const detail = useQuery({
    queryKey: ["detail", id],
    queryFn: () => call("detail", { id }),
    enabled: !!id,
  })
  const data = detail.data
  const update = data && live[data.id]
  const current =
    update &&
    data.job?.status === "running" &&
    update.job.run_id === data.job.run_id
      ? update
      : undefined
  const r = data && current ? { ...data, job: current.job } : data
  const settingsGuard = useRef<ExitGuard>(null)
  const [settings, setup] = useState<Tab>(),
    [capture, setCapture] = useState<Action>(null),
    [recording, setRecording] = useState(false)
  const [editing, edit] = useState(false),
    [renaming, rename] = useState<{
      id: string
      title: string
    }>()
  const [page, setPage] = useState<Page>({
    mode: "transcript",
  })
  const dock = useDock()
  const [request, setRequest] = useState<ChatRequest>()
  const [markers, mark] = useState<number[]>([])
  const [resumeAction, resumeAfterSetup] = useState<{
    id: string
    kind: string
    recovery?: string
    resume: boolean
  }>()
  function ask(request: ChatRequest) {
    setRequest(request)
    dock.show(true)
  }
  // Load Chat on first use and keep its scroll position when the panel slides away.
  const [chatRecord, setChatRecord] = useState<string>()
  if (dock.open && chatRecord !== id) setChatRecord(id)
  const side = useSideEditor(prefs.autosave)
  const corrections = useTranscriptEditor(r, side)
  const playback = useRef(0)
  const [reveal, setReveal] = useState<TranscriptTarget>()
  const followSeek = useCallback((at: number) => setReveal({ at }), [])
  const [collapsed, collapse] = useState(false)
  const [sidebar, left] = useState(264)
  const [compactPlayers, setCompactPlayers] = useState({
    transcript: false,
    writing: true,
  })
  const playerMode = page.mode === "transcript" ? "transcript" : "writing"
  // The player owns fractional time. Only re-render the transcript on a
  // turn boundary, even when it contains thousands of rows.
  const turns = current?.segments.length
    ? current.segments
    : r?.transcript.segments
  const [active, setActive] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [clip, setClip] = useState<PlaybackRequest>()
  const [seek, jump] = useState<PlaybackRequest>()
  const playTurn = useCallback(
    (at: number, end?: number) =>
      jump({ at, end, toggle: end !== undefined ? "turn" : undefined }),
    [],
  )
  const updateTime = useCallback(
    (at: number) => {
      playback.current = at
      setActive(turns ? activeSegment(turns, at) : -1)
    },
    [turns],
  )
  useLayoutEffect(() => {
    updateTime(playback.current)
  }, [updateTime])
  const onCreated = useCallback((noteId: string) => {
    setPage((active) =>
      active.mode === "note" && !active.noteId ? { ...active, noteId } : active,
    )
  }, [])
  const editor = useDraft(prefs.autosave, onCreated)
  const field = useRef<HTMLInputElement>(null)
  const selectedNote =
    page.mode === "note" && !page.noteId
      ? page.initial
      : "noteId" in page
        ? r?.notes.find((n) => n.id === page.noteId)
        : undefined
  const currentNote =
    editor.draft?.record === id && editor.draft?.note.id === selectedNote?.id
      ? editor.draft?.note
      : selectedNote
  async function guard() {
    if (!(await corrections.close())) return false
    if (side.draft && !(await side.close())) return false
    if (!editor.draft) return true
    if ((prefs.autosave && !editor.failed) || editor.saving)
      return editor.persist()
    const leave = await resolveUnsaved(
      t,
      t("Save changes to this note?", "保存对此笔记的更改吗？"),
      editor.persist,
    )
    if (leave) editor.change()
    return leave
  }
  const assistant = useAssistant(
    r,
    currentNote,
    editor,
    side,
    corrections,
    dock,
    async (next) => {
      if (!(await guard())) return false
      setPage(next)
      return true
    },
    (row) => {
      void (async () => {
        if (page.mode !== "transcript" && !(await guard())) return
        setPage({ mode: "transcript" })
        setReveal({ row })
        dock.reveal()
      })()
    },
  )
  const saveCurrentNote = () => {
    if (corrections.draft) return corrections.persist()
    if (side.draft) return side.persist()
    // A chat answer remains a preview until the user edits it or explicitly saves.
    if (
      page.mode === "note" &&
      page.fromChat &&
      !page.noteId &&
      r &&
      selectedNote &&
      !editor.draft
    )
      editor.change({ record: r.id, note: selectedNote })
    return editor.persist()
  }
  // Only the grid that started this job may open the result. Any navigation
  // replaces that page, so a background result cannot displace an editor.
  if (
    page.mode === "notes-grid" &&
    page.waiting &&
    r?.job &&
    r.id === page.waiting.record &&
    r.job.run_id !== page.waiting.previousRun &&
    r.job.status !== "running"
  ) {
    const { kind, runId } = page.waiting
    const result =
      r.job.run_id !== runId || r.job.kind !== kind
        ? undefined
        : r.job.status === "completed"
          ? r.notes.find((n) => n.id === r.job?.result_note)
          : r.job.status === "failed"
            ? r.notes.find((n) => n.id === r.job?.recovery?.note_id)
            : undefined
    setPage(
      result ? { mode: "note", noteId: result.id } : { mode: "notes-grid" },
    )
  }
  const change = (next: string) => {
    if (next !== id) {
      side.change()
      setReveal(undefined)
      select(next)
      setRequest(undefined)
      resumeAfterSetup(undefined)
      jump(undefined)
      playback.current = 0
      setActive(-1)
      setPlaying(false)
      setClip(undefined)
      setPage({ mode: "transcript" })
    }
  }
  async function navigate(next: Page) {
    if (!(await guard())) return
    setPage((active) => {
      // The first save can assign an ID while navigation is waiting.
      const sameDraft =
        page.mode === "note" &&
        page.initial &&
        active.mode === "note" &&
        active.initial === page.initial
      return active === page || sameDraft ? next : active
    })
  }
  async function switchTo(next: string) {
    if (next !== id && (await guard())) change(next)
  }
  const saved = (next: string) => {
    search("")
    setFilter("all")
    // A new row becomes the first library item before the draft prompt resolves.
    if (id) select(id)
    if (next === id) {
      jump(undefined)
      playback.current = 0
      setActive(-1)
      setPlaying(false)
      setClip(undefined)
    }
    refresh(next)
    void switchTo(next)
    setCapture(null)
    edit(false)
  }
  function openCapture(action: Action) {
    if (recording && action === "import") return
    setCapture(action)
  }
  useEffect(() => {
    const progress = listen<LiveUpdate>("job-progress", ({ payload }) => {
      setLive((old) => {
        const prior = old[payload.id]
        if (prior && prior.job.started > payload.job.started) return old
        const segments =
          payload.replace || prior?.job.run_id !== payload.job.run_id
            ? payload.segments
            : payload.segments.length
              ? prior.segments.concat(payload.segments)
              : prior.segments
        return { ...old, [payload.id]: { ...payload, segments } }
      })
    })
    const off = listen<{ id: string; run_id: string }>(
      "job-update",
      ({ payload: { id, run_id } }) => {
        setLive((old) => {
          if (old[id]?.job.run_id !== run_id) return old
          const next = { ...old }
          delete next[id]
          return next
        })
        refresh(id)
      },
    )
    const fail = listen<string>("job-error", (event) => report(event.payload))
    return () => {
      void progress.then((fn) => fn())
      void off.then((fn) => fn())
      void fail.then((fn) => fn())
    }
  }, [])
  const guardOnClose = useEffectEvent(guard)
  const hasDraft =
    !!corrections.draft ||
    corrections.saving ||
    !!editor.draft ||
    side.dirty ||
    side.saving
  useEffect(() => {
    const hasWork = recording || hasJobs
    if (!hasWork && !hasDraft && !settings) return
    const off = getCurrentWindow().onCloseRequested(async (event) => {
      event.preventDefault()
      if (
        hasWork &&
        !(await confirm(
          t(
            "Quit Finch? Unsaved audio will be lost and active requests will stop.",
            "退出 Finch？未保存的录音将丢失，正在处理的请求将停止。",
          ),
          { kind: "warning" },
        ))
      )
        return
      if (settingsGuard.current && !(await settingsGuard.current.canLeave()))
        return
      if (!(await guardOnClose())) return
      await getCurrentWindow().destroy()
    })
    return () => {
      void off.then((fn) => fn())
    }
  }, [recording, hasDraft, hasJobs, settings, t])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || document.querySelector("dialog[open]"))
        return
      switch (e.key.toLowerCase()) {
        case "j":
          if (!r) return
          if (!e.repeat) dock.toggle()
          break
        case ",":
          setup("general")
          break
        case "f":
          if (
            !e.shiftKey &&
            r &&
            (page.mode === "note" ||
              (page.mode === "transcript" &&
                (r.transcript.text ||
                  r.side_notes.length ||
                  current?.segments.length)))
          ) {
            dock.reveal()
            window.dispatchEvent(new Event("finch-find"))
            break
          }
          collapse(false)
          requestAnimationFrame(() => field.current?.select())
          break
        case "n":
          openCapture("record")
          break
        case "o":
          openCapture("import")
          break
        case "s":
          void saveCurrentNote()
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  const visible = rows
    .filter((row) => {
      if (filter === "transcript" && !row.ready) return false
      if (filter === "notes" && !row.noteCount) return false
      if (
        filter === "pending" &&
        row.job?.status !== "running" &&
        !chats.includes(row.id) &&
        !launches.has(row.id)
      )
        return false
      return (
        row.title.toLowerCase().includes(query.trim().toLowerCase()) ||
        !!results?.[row.id]
      )
    })
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  async function openHit(row: Summary, hit: LibraryHit) {
    if (!(await guard())) return
    change(row.id)
    dock.reveal()
    if (hit.note) {
      setPage({ mode: "note", noteId: hit.note, find: term })
    } else {
      setPage({ mode: "transcript" })
      setReveal({ query: term, side: hit.side, row: hit.row ?? undefined })
    }
  }
  async function run(kind: string, recovery?: string, resume = false) {
    if (!r || launchLock.current.has(r.id) || r.job?.status === "running")
      return
    launchLock.current.add(r.id)
    setLaunches(new Set(launchLock.current))
    try {
      await launch(kind, recovery, resume)
    } finally {
      launchLock.current.delete(r.id)
      setLaunches(new Set(launchLock.current))
    }
  }
  async function launch(kind: string, recovery?: string, resume = false) {
    if (
      !r ||
      !(await corrections.close()) ||
      (side.draft && !(await side.close()))
    )
      return
    const config = activeProfile(kind === "speech" ? prefs.speech : prefs.llm)
    if (!config) {
      resumeAfterSetup({ id: r.id, kind, recovery, resume })
      setup(kind === "speech" ? "speech" : "llm")
      return
    }
    resumeAfterSetup(undefined)
    if (kind !== "speech" && !(await guard())) return
    const confirmedCorrection =
      kind === "speech"
        ? client.getQueryData<RecordingData>(["detail", r.id])?.transcript
            .correction
        : undefined
    if (
      confirmedCorrection &&
      !(await confirm(
        t(
          "Transcribe again? A successful transcription will replace your corrections. If you cancel or transcription fails, your edits will be kept.",
          "重新转写吗？转写成功后会替换你修改的内容。取消或转写失败时将保留更改。",
        ),
        { kind: "warning", okLabel: t("Transcribe again", "重新转写") },
      ))
    )
      return
    const runId = await call("process", {
      confirmedCorrection,
      id: r.id,
      kind,
      profile: config.profile,
      recovery,
      resume,
    })
    if (kind !== "speech") {
      const waiting = {
        record: r.id,
        kind,
        runId,
        previousRun: r.job?.run_id,
      }
      setPage((active) =>
        active === page ? { mode: "notes-grid", waiting } : active,
      )
    }
    refresh()
    await client.invalidateQueries({ queryKey: ["detail", r.id] })
  }
  async function remove(row: Summary | RecordingData) {
    if (row.id === id && !(await corrections.close())) return
    if (
      !(await confirm(
        t(
          "Delete this recording, transcript, notes and chats?",
          "删除录音、转写文本、所有笔记和对话？",
        ) +
          "\n\n" +
          row.title,
        { kind: "warning" },
      ))
    )
      return
    await call("delete_recording", { id: row.id })
    saveTabs(row.id, undefined)
    client.removeQueries({ queryKey: ["chat", row.id] })
    client.removeQueries({ queryKey: ["chat-session", row.id] })
    if (id === row.id) {
      editor.change()
      change("")
    }
    refresh()
  }
  function actions(row: Summary | RecordingData) {
    const summary = "ready" in row ? row : rows.find((x) => x.id === row.id)
    const pinned = !!summary?.pinned
    return (
      <Menu label={t("More actions", "更多操作")} icon={<Ellipsis />}>
        <button
          onClick={() =>
            void call("pin_recording", { id: row.id, pinned: !pinned })
              .then(() => client.invalidateQueries({ queryKey: ["library"] }))
              .catch(report)
          }
        >
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? t("Unpin", "取消置顶") : t("Pin recording", "置顶录音")}
        </button>
        <button onClick={() => rename({ id: row.id, title: row.title })}>
          <Pencil />
          {t("Rename", "重命名")}
        </button>
        {row.id === id && summary?.ready && (
          <button
            disabled={row.job?.status === "running"}
            onClick={() => void run("speech").catch(report)}
          >
            <RefreshCw />
            {t("Transcribe again", "重新转写")}
          </button>
        )}
        <button
          disabled={row.job?.status === "running" || chats.includes(row.id)}
          className="danger"
          onClick={() => void remove(row).catch(report)}
        >
          <Trash2 />
          {t("Delete", "删除")}
        </button>
      </Menu>
    )
  }
  async function download(ext: string) {
    if (!r) return
    const annotations = ext === "side-notes"
    if ((annotations || ext === "txt") && !(await corrections.close())) return
    if (annotations && !(await side.persist())) return
    const markdown = ext === "md"
    const name = markdown
      ? selectedNote!.title
      : annotations
        ? r.title + " - " + t("Side notes", "旁注")
        : r.title
    const suffix = annotations ? "md" : ext
    const path = await save({
      defaultPath: name.replace(/[<>:"/\\|?*]/g, "-") + "." + suffix,
      filters: [{ name: suffix.toUpperCase(), extensions: [suffix] }],
    })
    if (!path) return
    const pending = toast.loading(t("Exporting…", "正在导出…"))
    try {
      await call("export_file", {
        id: r.id,
        kind: markdown ? selectedNote!.id : ext,
        path,
      })
      toast.success(t("Exported", "已导出"), { id: pending })
    } catch (error) {
      toast.dismiss(pending)
      throw error
    }
  }
  const group = (x: Summary) =>
    x.pinned ? t("Pinned", "置顶") : groupDate(x.created, prefs.language)
  const job = r?.job,
    running = job?.status === "running"
  const recovery =
    job?.recovery && r?.notes.find((note) => note.id === job.recovery?.note_id)
  const style = {
    "--sidebar": sidebar + "px",
  } as CSSProperties
  const welcome =
    !r && !list.error && !detail.error && !list.isLoading && !detail.isLoading
  const primary = (
    <button className="primary" onClick={() => openCapture("record")}>
      <b className="red" />
      {recording ? t("Recording", "录音中") : t("Record", "录音")}
    </button>
  )
  const secondary = (
    <button disabled={recording} onClick={() => openCapture("import")}>
      <FileUp />
      {t("Import", "导入")}
    </button>
  )
  return (
    <div className="app" style={style} data-collapsed={collapsed}>
      <aside className="library" inert={collapsed}>
        <header>
          <strong>
            <img src="/finch.svg" alt="" />
            Finch
          </strong>
          <Icon
            label={t("Hide sidebar", "隐藏侧栏")}
            onClick={() => collapse(true)}
          >
            <PanelLeft />
          </Icon>
        </header>
        {!welcome && (
          <div className="libTools">
            <div className="row">
              {primary}
              {secondary}
            </div>
            <div className="search">
              <Search />
              <input
                ref={field}
                value={query}
                onChange={(e) => search(e.target.value)}
                aria-label={t("Search library", "搜索录音库")}
                placeholder={t("Search library", "搜索录音库")}
                onKeyDown={(e) => {
                  if (e.key === "Escape") search("")
                }}
              />
              {query ? (
                <Icon label={t("Clear", "清除")} onClick={() => search("")}>
                  <X />
                </Icon>
              ) : (
                <kbd>{mod}⇧F</kbd>
              )}
            </div>
            {(rows.length > 0 || filter !== "all") && (
              <div className="libraryFilter">
                <Picker
                  label={t("Filter recordings", "筛选录音")}
                  value={filter}
                  onChange={setFilter}
                  options={[
                    ["all", t("All recordings", "全部录音")],
                    ["transcript", t("With transcript", "已转写")],
                    ["notes", t("With notes", "有笔记")],
                    ["pending", t("Processing", "处理中")],
                  ]}
                />
                <small>{visible.length}</small>
              </div>
            )}
          </div>
        )}
        <div className="entries">
          {matches.error && term && (
            <button className="link" onClick={() => void matches.refetch()}>
              {t("Retry content search", "重试内容搜索")}
            </button>
          )}
          {!welcome && !visible.length && (
            <small>
              {query && (matches.isFetching || term !== query.trim())
                ? t("Searching…", "搜索中…")
                : query || filter !== "all"
                  ? t("No matching recordings", "没有匹配的录音")
                  : t("No recordings yet", "暂无录音")}
            </small>
          )}
          {visible.map((row, i) => (
            <div key={row.id}>
              {(!i || group(visible[i - 1]) !== group(row)) && (
                <h4>{group(row)}</h4>
              )}
              <div className={"entry " + (id === row.id ? "selected" : "")}>
                <button
                  className="entryButton"
                  aria-current={id === row.id}
                  onClick={() => void switchTo(row.id)}
                >
                  <span>{row.title}</span>
                  {!query && row.preview && (
                    <span className="entryPreview">
                      {notePreview(row.preview)}
                    </span>
                  )}
                  {launches.has(row.id) && row.job?.status !== "running" ? (
                    <small role="status">{t("Preparing…", "正在准备…")}</small>
                  ) : row.job?.status === "running" ? (
                    <JobProgress job={row.job} compact />
                  ) : (
                    <small>
                      {clock(row.audio.duration)}
                      {row.noteCount > 0 && (
                        <span>
                          ·{" "}
                          {t(
                            row.noteCount === 1
                              ? "1 note"
                              : row.noteCount + " notes",
                            row.noteCount + " 篇笔记",
                          )}
                        </span>
                      )}
                      {row.job?.status === "failed" ? (
                        <em className="danger">{t("Failed", "失败")}</em>
                      ) : row.ready ? (
                        <span>· {t("Transcribed", "已转写")}</span>
                      ) : (
                        <span>· {t("Audio only", "仅音频")}</span>
                      )}
                    </small>
                  )}
                </button>
                {row.id !== id && chats.includes(row.id) && (
                  <Icon
                    label={t("View active chat", "查看正在运行的对话")}
                    onClick={async () => {
                      if (row.id !== id) {
                        if (!(await guard())) return
                        change(row.id)
                      }
                      ask({ id: row.id, showActive: true })
                    }}
                  >
                    <LoaderCircle className="spin" />
                  </Icon>
                )}
                {actions(row)}
              </div>
              {results?.[row.id]?.map((hit, index) => (
                <button
                  key={index}
                  className="libraryHit"
                  onClick={() => void openHit(row, hit)}
                >
                  <b>
                    {hit.note
                      ? t("Note", "笔记")
                      : hit.side
                        ? t("Side note", "旁注")
                        : t("Transcript", "转写")}
                    {hit.at != null && " · " + clock(hit.at)}
                  </b>
                  <span>{hit.text}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <button className="prefs" onClick={() => setup("general")}>
          <Settings2 />
          {t("Settings", "设置")}
          <kbd>{mod},</kbd>
        </button>
        <Divider
          resize={(n) => left((v) => Math.max(224, Math.min(345, v + n)))}
        />
      </aside>
      <main>
        <header className="toolbar">
          {collapsed && (
            <>
              <Icon
                label={t("Show sidebar", "显示侧栏")}
                onClick={() => collapse(false)}
              >
                <PanelLeft />
              </Icon>
              <Icon
                label={t("Settings", "设置")}
                onClick={() => setup("general")}
              >
                <Settings2 />
              </Icon>
              {!welcome && (
                <>
                  <Icon
                    label={t("Record", "录音")}
                    onClick={() => openCapture("record")}
                  >
                    <Mic />
                  </Icon>
                  <Icon
                    label={t("Import", "导入")}
                    disabled={recording}
                    onClick={() => openCapture("import")}
                  >
                    <FileUp />
                  </Icon>
                </>
              )}
            </>
          )}
          {r ? (
            <>
              <div className="heading">
                <h1
                  title={r.title}
                  onDoubleClick={() => rename({ id: r.id, title: r.title })}
                >
                  {r.title}
                </h1>
                <small>
                  {new Date(r.created).toLocaleString(prefs.language, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  · {clock(r.audio.duration)}
                </small>
              </div>
              <div
                className="workspaceTabs"
                role="group"
                aria-label={t("Recording view", "录音视图")}
              >
                <button
                  aria-pressed={page.mode === "transcript"}
                  onClick={() => {
                    dock.reveal()
                    if (page.mode !== "transcript")
                      void navigate({ mode: "transcript" })
                  }}
                >
                  <TextAlignStart />
                  {t("Transcript", "转写")}
                </button>
                <button
                  aria-pressed={page.mode !== "transcript"}
                  onClick={() => {
                    dock.reveal()
                    if (page.mode !== "notes-grid")
                      void navigate({ mode: "notes-grid" })
                  }}
                >
                  <NotebookPen />
                  {t("Notes", "笔记")}
                </button>
                <button
                  aria-pressed={dock.open}
                  title={t("Toggle chat", "切换对话") + " · " + mod + "J"}
                  onClick={dock.toggle}
                >
                  {!dock.open && chats.includes(r.id) ? (
                    <LoaderCircle className="spin" />
                  ) : (
                    <MessageCircle />
                  )}
                  {t("Chat", "对话")}
                </button>
              </div>
              <Menu label={t("Export", "导出")} icon={<Download />}>
                {["wav", "txt", "md", "side-notes"].map((ext) => (
                  <button
                    key={ext}
                    disabled={
                      ext === "side-notes"
                        ? !r.side_notes.length
                        : ext === "txt"
                          ? !r.transcript.text
                          : ext === "md" &&
                            (!selectedNote?.id || !!editor.draft)
                    }
                    onClick={() => void download(ext).catch(report)}
                  >
                    <ArrowUpFromLine />
                    {ext === "wav"
                      ? t("Audio", "音频")
                      : ext === "txt"
                        ? t("Transcript", "转写")
                        : ext === "side-notes"
                          ? t("Side notes", "旁注")
                          : t("Note", "笔记")}{" "}
                    .{ext === "side-notes" ? "md" : ext}
                  </button>
                ))}
              </Menu>
              {actions(r)}
            </>
          ) : (
            <h2>{t("Library", "录音库")}</h2>
          )}
        </header>
        {list.error || detail.error ? (
          <div className="center">
            <p>{String(list.error || detail.error)}</p>
            <button onClick={() => refresh(id)}>{t("Retry", "重试")}</button>
          </div>
        ) : list.isLoading || detail.isLoading ? (
          <div className="center">
            <LoaderCircle className="spin" />
          </div>
        ) : !r ? (
          <section className="welcome">
            <div className="welcomeArt" aria-hidden>
              {Array.from({ length: 53 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height:
                      5 +
                      Math.abs(Math.sin(i * 2.41)) *
                        Math.pow(Math.sin((i * Math.PI) / 52), 1.8) *
                        90,
                  }}
                />
              ))}
              <div>
                <Mic />
              </div>
            </div>
            <h1>{t("Make your first recording", "创建第一条录音")}</h1>
            <p>
              {t(
                "Record a conversation or drop an audio file here.",
                "录制对话，或将音频文件拖放到这里。",
              )}
            </p>
            <div className="row">
              {primary}
              {secondary}
            </div>
            {!activeProfile(prefs.speech) && (
              <button className="link" onClick={() => setup("speech")}>
                <AudioLines />
                {t("Set up speech model", "配置语音识别模型")}
              </button>
            )}
          </section>
        ) : (
          <div
            className="workArea"
            data-chat-open={dock.open}
            style={{ "--chat-size": dock.width + "px" } as CSSProperties}
          >
            <div className="workContent" inert={dock.full && dock.open}>
              {(running || job?.status === "failed") && (
                <div className="job">
                  {running ? (
                    <>
                      <JobProgress job={job} />
                      <button
                        disabled={cancelling === job.run_id}
                        onClick={() => void cancelJob(r.id, job).catch(report)}
                      >
                        {t("Cancel", "取消")}
                      </button>
                    </>
                  ) : (
                    <>
                      <span
                        title={
                          job.error ? providerMessage(job.error, t) : undefined
                        }
                      >
                        {job.error && providerMessage(job.error, t)}
                        {recovery &&
                          !recovery.coverage?.condensed &&
                          t(
                            " Recovery draft saved in Notes.",
                            " 恢复草稿已保存至笔记。",
                          )}
                      </span>
                      {recovery &&
                        (page.mode !== "note" ||
                          page.noteId !== recovery.id) && (
                          <button
                            onClick={() =>
                              void navigate({
                                mode: "note",
                                noteId: recovery.id,
                              })
                            }
                          >
                            {recovery.coverage?.condensed
                              ? t("Open summary", "查看摘要")
                              : t("Open draft", "查看草稿")}
                          </button>
                        )}
                      {job.kind !== "speakers" && (
                        <button
                          onClick={() =>
                            void run(
                              job.kind,
                              recovery?.id,
                              job.kind !== "speech",
                            ).catch(report)
                          }
                        >
                          {recovery
                            ? job.kind === "meeting_summary"
                              ? t("Retry final summary", "重试生成最终摘要")
                              : t("Retry final note", "重试撰写笔记")
                            : job.kind === "speech"
                              ? t("Retry", "重试")
                              : t("Resume generation", "继续生成")}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
              {resumeAction?.id === r.id &&
                !settings &&
                activeProfile(
                  resumeAction.kind === "speech" ? prefs.speech : prefs.llm,
                ) && (
                  <div className="resumeAction">
                    <span>{t("Model ready", "模型已就绪")}</span>
                    <button
                      className="link"
                      disabled={running}
                      onClick={() =>
                        void run(
                          resumeAction.kind,
                          resumeAction.recovery,
                          resumeAction.resume,
                        ).catch(report)
                      }
                    >
                      {resumeAction.kind === "speech"
                        ? t("Transcribe", "转写")
                        : resumeAction.kind === "meeting_summary"
                          ? t("Generate summary", "生成摘要")
                          : t("Generate note", "生成笔记")}
                    </button>
                    <Icon
                      label={t("Dismiss", "关闭")}
                      onClick={() => resumeAfterSetup(undefined)}
                    >
                      <X />
                    </Icon>
                  </div>
                )}
              <Player
                markers={markers}
                key={r.audio.file}
                audio={r.audio}
                update={updateTime}
                onSeek={followSeek}
                onPlaying={setPlaying}
                onClip={setClip}
                seek={seek}
                edit={() =>
                  void guard().then((ok) => {
                    if (ok) edit(true)
                  })
                }
                disabled={running}
                compact={compactPlayers[playerMode]}
                toggleCompact={() =>
                  setCompactPlayers((values) => ({
                    ...values,
                    [playerMode]: !values[playerMode],
                  }))
                }
              />
              <RecordingPanel
                key={
                  r.id +
                  page.mode +
                  (page.mode === "note"
                    ? (page.draftKey ?? page.noteId) + (page.find ?? "")
                    : "")
                }
              >
                {page.mode === "transcript" ? (
                  <Transcript
                    ask={ask}
                    mark={mark}
                    summary={() => void run("meeting_summary").catch(report)}
                    corrections={corrections}
                    side={side}
                    reveal={reveal}
                    preview={current?.segments}
                    r={r}
                    prefs={prefs}
                    active={active}
                    playing={playing}
                    clip={clip}
                    seek={playTurn}
                    run={() => void run("speech").catch(report)}
                    setup={() => void run("speech").catch(report)}
                    speechSettings={() => setup("speech")}
                    speakers={() => setup("speakers")}
                  />
                ) : (
                  <Notes
                    assistant={assistant}
                    page={page}
                    r={r}
                    prefs={prefs}
                    note={selectedNote}
                    navigate={navigate}
                    settings={() => setup("llm")}
                    generate={(kind, source) => run(kind, source).catch(report)}
                    transcribe={() => void run("speech").catch(report)}
                    exportNote={() => void download("md").catch(report)}
                    editor={editor}
                    saveCurrent={saveCurrentNote}
                    backToChat={() => {
                      dock.show(true)
                      void navigate({ mode: "notes-grid" })
                    }}
                  />
                )}
              </RecordingPanel>
            </div>
            <aside
              className={"chatDock" + (dock.full ? " fullChat" : "")}
              inert={!dock.open}
            >
              <DockHeader dock={dock} />
              {chatRecord === r.id && (
                <RecordingPanel key={r.id}>
                  <Chat
                    key={r.id}
                    assistant={assistant}
                    r={r}
                    request={request?.id === r.id ? request : undefined}
                    handled={() => setRequest(undefined)}
                    playback={playback}
                    updated={detail.dataUpdatedAt}
                    prefs={prefs}
                    seek={(at) => jump({ at })}
                    createNote={(initial) =>
                      void navigate({
                        mode: "note",
                        noteId: "",
                        initial,
                        draftKey: crypto.randomUUID(),
                        fromChat: true,
                      }).then(dock.reveal)
                    }
                    openNote={(noteId) => {
                      dock.reveal()
                      void navigate({ mode: "note", noteId })
                    }}
                    write={() =>
                      navigate(
                        blankNotePage(r, t("Untitled note", "无标题笔记")),
                      ).then(dock.reveal)
                    }
                    setup={() => setup("llm")}
                    transcribe={() => void run("speech").catch(report)}
                  />
                </RecordingPanel>
              )}
            </aside>
          </div>
        )}
      </main>
      {settings && (
        <Preferences
          ref={settingsGuard}
          recording={recording}
          libraryBusy={recording || hasJobs || hasDraft}
          prefs={prefs}
          initial={settings}
          close={() => {
            setup(undefined)
          }}
        />
      )}
      {editing && r && (
        <EditAudio prefs={prefs} r={r} close={() => edit(false)} done={saved} />
      )}
      {renaming && !settings && (
        <Rename
          title={t("Rename recording", "重命名录音")}
          initial={renaming.title}
          suggest={
            rows.find((row) => row.id === renaming.id)?.ready
              ? {
                  profile: activeProfile(prefs.llm)?.profile,
                  id: renaming.id,
                  setup: () => setup("llm"),
                }
              : undefined
          }
          close={() => rename(undefined)}
          save={async (title) => {
            try {
              await call("rename", { id: renaming.id, title })
              refresh(renaming.id)
              rename(undefined)
            } catch (e) {
              report(e)
            }
          }}
        />
      )}
      <Capture
        action={capture}
        setAction={setCapture}
        done={saved}
        prefs={prefs}
        busyChanged={setRecording}
      />
    </div>
  )
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
