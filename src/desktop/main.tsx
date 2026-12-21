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
  useIsMutating,
} from "@tanstack/react-query"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { confirm, save } from "@tauri-apps/plugin-dialog"
import { Toaster, toast } from "sonner"
import {
  AudioLines,
  ArrowUpFromLine,
  Check,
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
  type RecordingData,
} from "./api"
import { Icon, Divider, Menu, Rename } from "./controls"
import { Capture, type Action } from "./Capture"
import { FloatingRecorder } from "./FloatingRecorder"
import { Player, EditAudio, type PlaybackRequest } from "./Player"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import { Preferences } from "./Settings"
import { FolderSettings, useDataFolder } from "./FolderSettings"
import { Notes, blankNotePage, useDraft, type NotesPage } from "./Notes"
import { lazyPanel, RecordingPanel } from "./RecordingPanel"
import { Transcript } from "./Transcript"
import "./style.css"

const Chat = lazyPanel(
  () => import("./Chat"),
  <div className="center">
    <LoaderCircle className="spin" />
  </div>,
)
type Page = NotesPage | { mode: "transcript" } | { mode: "chat" }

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
      update.job.started === row.job.started
      ? { ...row, job: update.job }
      : row
  })
  const answering = useIsMutating({ mutationKey: ["ask-chat"] })
  const hasJobs =
    answering > 0 || rows.some((row) => row.job?.status === "running")
  const [selected, select] = useState(""),
    [query, search] = useState("")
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
    update.job.started === data.job.started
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
      speaker?: boolean
    }>()
  const [page, setPage] = useState<Page>({
    mode: "transcript",
  })
  const [collapsed, collapse] = useState(false)
  const [sidebar, left] = useState(264)
  const [compactPlayers, setCompactPlayers] = useState({
    transcript: false,
    writing: true,
  })
  const playerMode = page.mode === "transcript" ? "transcript" : "writing"
  const [time, setTime] = useState(0),
    [seek, jump] = useState<PlaybackRequest>()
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
  const saveCurrentNote = () => {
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
    r.job.started !== page.waiting.previousStart &&
    r.job.status !== "running"
  ) {
    const { previousIds, kind } = page.waiting
    const result =
      r.job.kind === kind && r.job.status === "completed"
        ? r.notes.find((n) => n.model && !previousIds.has(n.id))
        : undefined
    setPage(
      result ? { mode: "note", noteId: result.id } : { mode: "notes-grid" },
    )
  }
  const guard = useCallback(async () => {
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
  }, [editor, prefs.autosave, t])
  const change = (next: string) => {
    if (next !== id) {
      select(next)
      jump(undefined)
      setTime(0)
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
    // A new row becomes the first library item before the draft prompt resolves.
    if (id) select(id)
    if (next === id) {
      jump(undefined)
      setTime(0)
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
        const segments =
          payload.replace || prior?.job.started !== payload.job.started
            ? payload.segments
            : payload.segments.length
              ? prior.segments.concat(payload.segments)
              : prior.segments
        return { ...old, [payload.id]: { ...payload, segments } }
      })
    })
    const off = listen<string>("job-update", ({ payload: id }) => {
      setLive((old) => {
        const next = { ...old }
        delete next[id]
        return next
      })
      refresh(id)
    })
    const fail = listen<string>("job-error", (event) => report(event.payload))
    return () => {
      void progress.then((fn) => fn())
      void off.then((fn) => fn())
      void fail.then((fn) => fn())
    }
  }, [])
  const guardOnClose = useEffectEvent(guard)
  const hasDraft = !!editor.draft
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
        case ",":
          setup("general")
          break
        case "f":
          collapse(false)
          requestAnimationFrame(() => field.current?.focus())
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
  const visible = rows.filter((row) =>
    row.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function run(kind: string) {
    if (!r) return
    if (kind === "speakers") {
      await call("process", { id: r.id, kind })
      refresh(r.id)
      return
    }
    const config = activeProfile(kind === "speech" ? prefs.speech : prefs.llm)
    if (!config) {
      setup(kind === "speech" ? "speech" : "llm")
      return
    }
    if (kind !== "speech" && !(await guard())) return
    await call("process", { id: r.id, kind, profile: config.profile })
    if (kind !== "speech") {
      const waiting = {
        record: r.id,
        kind,
        previousStart: r.job?.started,
        previousIds: new Set(r.notes.map((n) => n.id)),
      }
      setPage((active) =>
        active === page ? { mode: "notes-grid", waiting } : active,
      )
    }
    refresh(r.id)
  }
  async function remove(row: Summary | RecordingData) {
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
    return (
      <Menu label={t("More actions", "更多操作")} icon={<Ellipsis />}>
        <button onClick={() => rename({ id: row.id, title: row.title })}>
          <Pencil />
          {t("Rename", "重命名")}
        </button>
        <button
          disabled={row.job?.status === "running"}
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
    const markdown = ext === "md"
    const name = markdown ? selectedNote!.title : r.title
    const path = await save({
      defaultPath: name.replace(/[<>:"/\\|?*]/g, "-") + "." + ext,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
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
  const group = (x: Summary) => groupDate(x.created, prefs.language)
  const job = r?.job,
    running = job?.status === "running"
  const style = {
    "--sidebar": collapsed ? "0px" : sidebar + "px",
  } as CSSProperties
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
    <div className="app" style={style}>
      {!collapsed && (
        <aside className="library">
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
                placeholder={t("Search recordings", "搜索录音")}
              />
              {query ? (
                <Icon label={t("Clear", "清除")} onClick={() => search("")}>
                  <X />
                </Icon>
              ) : (
                <kbd>{mod}F</kbd>
              )}
            </div>
          </div>
          <div className="entries">
            {!visible.length && (
              <small>
                {query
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
                    {row.job?.status === "running" ? (
                      <JobProgress job={row.job} compact />
                    ) : (
                      <small>
                        {clock(row.audio.duration)} ·{" "}
                        {new Date(row.created).toLocaleTimeString(
                          prefs.language,
                          { hour: "2-digit", minute: "2-digit" },
                        )}
                        {row.job?.status === "failed" ? (
                          <em className="danger">{t("Failed", "失败")}</em>
                        ) : row.ready ? (
                          <Check />
                        ) : null}
                      </small>
                    )}
                  </button>
                  {actions(row)}
                </div>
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
      )}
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
                  onClick={() => void navigate({ mode: "transcript" })}
                >
                  <TextAlignStart />
                  {t("Transcript", "转写")}
                </button>
                <button
                  aria-pressed={
                    page.mode !== "transcript" && page.mode !== "chat"
                  }
                  onClick={() => {
                    if (page.mode !== "notes-grid")
                      void navigate({ mode: "notes-grid" })
                  }}
                >
                  <NotebookPen />
                  {t("Notes", "笔记")}
                </button>
                <button
                  aria-pressed={page.mode === "chat"}
                  onClick={() => void navigate({ mode: "chat" })}
                >
                  <MessageCircle />
                  {t("Chat", "对话")}
                </button>
              </div>
              <Menu label={t("Export", "导出")} icon={<Download />}>
                {["wav", "txt", "md"].map((ext) => (
                  <button
                    key={ext}
                    disabled={
                      ext === "txt"
                        ? !r.transcript.text
                        : ext === "md" && (!selectedNote?.id || !!editor.draft)
                    }
                    onClick={() => void download(ext).catch(report)}
                  >
                    <ArrowUpFromLine />
                    {ext === "wav"
                      ? t("Audio", "音频")
                      : ext === "txt"
                        ? t("Transcript", "转写")
                        : t("Note", "笔记")}{" "}
                    .{ext}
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
              <br />
              {t("Your library stays on this computer.", "录音库存储在本机。")}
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
          <>
            {(running ||
              job?.status === "failed" ||
              job?.status === "cancelled") && (
              <div className="job">
                {running ? (
                  <>
                    <JobProgress job={job} />
                    <button
                      onClick={() =>
                        void call("cancel", { id: r.id }).catch(report)
                      }
                    >
                      {t("Cancel", "取消")}
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      {job.status === "cancelled"
                        ? t("Cancelled", "已取消")
                        : job.error && providerMessage(job.error, t)}
                    </span>
                    <button onClick={() => void run(job.kind).catch(report)}>
                      {t("Retry", "重试")}
                    </button>
                  </>
                )}
              </div>
            )}
            <Player
              key={r.audio.file}
              audio={r.audio}
              update={setTime}
              seek={seek}
              edit={() => edit(true)}
              disabled={running}
              compact={compactPlayers[playerMode]}
              toggleCompact={() =>
                setCompactPlayers((values) => ({
                  ...values,
                  [playerMode]: !values[playerMode],
                }))
              }
            />
            <RecordingPanel key={r.id + page.mode}>
              {page.mode === "transcript" ? (
                <Transcript
                  preview={current?.segments}
                  r={r}
                  prefs={prefs}
                  time={time}
                  seek={(at, end) => jump({ at, end })}
                  rename={(title) => rename({ id: r.id, title, speaker: true })}
                  run={() => void run("speech").catch(report)}
                  setup={() => setup("speech")}
                  analyze={() => void run("speakers").catch(report)}
                  speakers={() => setup("speakers")}
                />
              ) : page.mode === "chat" ? (
                <Chat
                  r={r}
                  updated={detail.dataUpdatedAt}
                  prefs={prefs}
                  seek={(at) => jump({ at })}
                  createNote={(initial) =>
                    void navigate({
                      mode: "note",
                      noteId: "",
                      initial,
                      fromChat: true,
                    })
                  }
                  openNote={(noteId) => void navigate({ mode: "note", noteId })}
                  write={() =>
                    navigate(blankNotePage(r, t("Untitled note", "无标题笔记")))
                  }
                  setup={() => setup("llm")}
                  transcribe={() => void run("speech").catch(report)}
                />
              ) : (
                <Notes
                  page={page}
                  r={r}
                  prefs={prefs}
                  note={selectedNote}
                  navigate={navigate}
                  settings={() => setup("llm")}
                  generate={(kind) => run(kind).catch(report)}
                  transcribe={() => void run("speech").catch(report)}
                  exportNote={() => void download("md").catch(report)}
                  editor={editor}
                  saveCurrent={saveCurrentNote}
                  backToChat={() => void navigate({ mode: "chat" })}
                />
              )}
            </RecordingPanel>
          </>
        )}
      </main>
      {settings && (
        <Preferences
          ref={settingsGuard}
          libraryBusy={recording || hasJobs || hasDraft}
          prefs={prefs}
          initial={settings}
          close={() => {
            setup(undefined)
          }}
        />
      )}
      {editing && r && (
        <EditAudio r={r} close={() => edit(false)} done={saved} />
      )}
      {renaming && (
        <Rename
          title={
            renaming.speaker
              ? t("Rename speaker", "重命名说话人")
              : t("Rename recording", "重命名录音")
          }
          initial={renaming.title}
          close={() => rename(undefined)}
          save={async (title) => {
            try {
              if (renaming.speaker)
                await call("speaker", {
                  id: renaming.id,
                  old: renaming.title,
                  name: title,
                })
              else await call("rename", { id: renaming.id, title })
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
