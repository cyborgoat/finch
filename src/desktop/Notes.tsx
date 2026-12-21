import { Templates } from "./Templates"
import { useState, useEffect, useCallback, useRef } from "react"
import {
  Plus,
  NotebookPen,
  Trash2,
  LayoutTemplate,
  ArrowLeft,
  Check,
  Download,
  Ellipsis,
  FileText,
  Pencil,
  Feather,
  AudioLines,
} from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import {
  type RecordingData,
  type Settings,
  type Note,
  activeProfile,
  connectionWarning,
  call,
  client,
  useText,
  report,
} from "./api"
import { Menu, Modal } from "./controls"
import { lazyPanel } from "./RecordingPanel"

function LoadingNote() {
  const t = useText()
  return <p>{t("Loading note…", "正在加载笔记…")}</p>
}

const Editor = lazyPanel(
  async () => {
    const { InitializedMDXEditor } =
      await import("@/components/documents/MdxEditorCore")
    return { default: InitializedMDXEditor }
  },
  <LoadingNote />,
)
export type Draft = { record: string; note: Note }

async function saveNote({ record, note }: Draft) {
  const id = await call("save_note", { id: record, note })
  // Keep the saved version available immediately when switching editors.
  client.setQueryData<RecordingData>(["detail", record], (data) => {
    if (!data) return data
    const saved = { ...note, id }
    const notes = [...data.notes]
    const index = notes.findIndex((n) => n.id === id)
    if (index === -1) notes.unshift(saved)
    else notes[index] = saved
    return { ...data, notes }
  })
  return id
}

export function blankNotePage(r: RecordingData, untitled: string): NotesPage {
  const used = new Set(r.notes.map((n) => n.title.trim() || untitled))
  let title = untitled
  for (let i = 2; used.has(title); i++) title = `${untitled} ${i}`
  return {
    mode: "note-edit",
    noteId: "",
    blank: { id: "", title, model: "", body: "" },
  }
}

export function useDraft(autosave: boolean, onCreated: (id: string) => void) {
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(false)
  const [failed, fail] = useState(false)
  const latest = useRef<Draft | undefined>(undefined)
  const pending = useRef<Promise<boolean> | null>(null)
  const change = useCallback((next?: Draft) => {
    latest.current = next
    fail(false)
    setDraft(next)
  }, [])
  const persist = useCallback(() => {
    if (pending.current) return pending.current
    if (!latest.current) return Promise.resolve(true)
    setSaving(true)
    async function save() {
      try {
        // A switch during autosave must wait for any newer edits as well.
        while (latest.current) {
          const snapshot = latest.current
          const id = await saveNote(snapshot)
          if (!snapshot.note.id) {
            // Edits queued during the insert must update the same note.
            const next = latest.current
            if (next && next !== snapshot && next.record === snapshot.record)
              change({ ...next, note: { ...next.note, id } })
            onCreated(id)
          }
          if (latest.current === snapshot) change()
        }
        return true
      } catch (e) {
        report(e)
        fail(true)
        return false
      } finally {
        pending.current = null
        setSaving(false)
      }
    }
    pending.current = save()
    return pending.current
  }, [change, onCreated])
  useEffect(() => {
    if (!autosave || !draft || failed || saving) return
    const timer = setTimeout(() => void persist(), 550)
    return () => clearTimeout(timer)
  }, [persist, draft, autosave, failed, saving])
  return { draft, saving, failed, persist, change }
}

export type NotesPage =
  | {
      mode: "notes-grid"
      waiting?: {
        record: string
        kind: string
        previousStart?: number
        previousIds: Set<string>
      }
    }
  | { mode: "note-view"; noteId: string }
  | { mode: "note-edit"; noteId: string; blank?: Note }

function preview(markdown: string) {
  return markdown
    .slice(0, 1500)
    .replace(/^(?:\s*```.*|\s*[-=*_ |:]{3,})$/gm, "")
    .replace(
      /^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/gm,
      "",
    )
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*|__|~~|[`|]|(?<!\w)[*_]|[*_](?!\w)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function Notes({
  r,
  prefs,
  page,
  note,
  navigate,
  generate,
  transcribe,
  settings,
  exportNote,
  editor,
}: {
  r: RecordingData
  prefs: Settings
  page: NotesPage
  note?: Note
  navigate: (next: NotesPage) => Promise<void>
  generate: (kind: string) => Promise<void>
  transcribe: () => void
  settings: () => void
  exportNote: () => void
  editor: ReturnType<typeof useDraft>
}) {
  const t = useText()
  const [dialog, setDialog] = useState<"new" | "templates">()
  const titleInput = useRef<HTMLInputElement>(null)
  const { draft, change, saving, failed } = editor
  const editing = page.mode === "note-edit"
  const current =
    draft?.record === r.id && draft.note.id === note?.id ? draft.note : note
  const untitled = t("Untitled note", "无标题笔记")
  const busy = r.job?.status === "running"
  const llm = activeProfile(prefs.llm)?.profile

  useEffect(() => {
    if (editing) titleInput.current?.select()
  }, [editing])

  async function remove() {
    if (
      !note ||
      !(await confirm(t("Permanently delete this note?", "永久删除此笔记？"), {
        kind: "warning",
      }))
    )
      return
    await call("delete_note", { id: r.id, note: note.id })
    client.setQueryData<RecordingData>(
      ["detail", r.id],
      (data) =>
        data && { ...data, notes: data.notes.filter((n) => n.id !== note.id) },
    )
    await navigate({ mode: "notes-grid" })
  }

  if (current && page.mode !== "notes-grid") {
    const update = (patch: Partial<Note>) => {
      change({ record: r.id, note: { ...current, ...patch } })
    }
    return (
      <section className={editing ? "notes writing" : "notes reading"}>
        <header>
          <button
            className="plain backNotes"
            onClick={() => void navigate({ mode: "notes-grid" })}
          >
            <ArrowLeft />
            {t("All notes", "全部笔记")}
          </button>
          {editing ? (
            <>
              <small role="status">
                {saving
                  ? t("Saving…", "正在保存…")
                  : failed
                    ? t("Save failed", "保存失败")
                    : draft
                      ? t("Unsaved changes", "未保存")
                      : current.id
                        ? t("Saved", "已保存")
                        : t("New note", "新建笔记")}
              </small>
              {draft && (!prefs.autosave || failed) && (
                <button disabled={saving} onClick={() => void editor.persist()}>
                  {failed ? t("Retry save", "重试保存") : t("Save", "保存")}
                </button>
              )}
              <button
                className="primary"
                onClick={() =>
                  void navigate({ mode: "note-view", noteId: current.id })
                }
              >
                <Check />
                {t("Done", "完成")}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() =>
                  void navigate({ mode: "note-edit", noteId: current.id })
                }
              >
                <Pencil />
                {t("Edit", "编辑")}
              </button>
              <Menu label={t("Note actions", "笔记操作")} icon={<Ellipsis />}>
                <button onClick={exportNote}>
                  <Download />
                  {t("Export Markdown", "导出 Markdown")}
                </button>
                <button
                  className="danger"
                  onClick={() => void remove().catch(report)}
                >
                  <Trash2 />
                  {t("Delete note", "删除笔记")}
                </button>
              </Menu>
            </>
          )}
        </header>
        <div className="noteScroll" key={page.mode}>
          <article className="notePage">
            {editing ? (
              <input
                ref={titleInput}
                className="noteTitle"
                aria-label={t("Note title", "笔记标题")}
                placeholder={untitled}
                value={current.title}
                onChange={(e) => update({ title: e.target.value })}
              />
            ) : (
              <h1 className="noteTitle">{current.title.trim() || untitled}</h1>
            )}
            <div className="editor">
              {!editing && !current.body.trim() ? (
                <p>
                  {t(
                    "This note is empty. Choose Edit to start writing.",
                    "这篇笔记是空的，点击编辑开始记录。",
                  )}
                </p>
              ) : (
                <Editor
                  markdown={current.body}
                  readOnly={!editing}
                  placeholder={editing ? t("Write a note…", "记录想法…") : ""}
                  onChange={
                    editing
                      ? (body, initial) => {
                          if (
                            !initial &&
                            body !== current.body &&
                            (current.id || current.body || body.trim())
                          )
                            update({ body })
                        }
                      : undefined
                  }
                  contentEditableClassName="prose"
                />
              )}
            </div>
          </article>
        </div>
      </section>
    )
  }

  const generating = busy && r.job?.stage === "note"
  const closeDialog = () => setDialog(undefined)
  function generateNote(kind: string) {
    closeDialog()
    return generate(kind)
  }
  const newNote = (
    <button
      className="primary"
      aria-haspopup="dialog"
      onClick={() => setDialog("new")}
    >
      <Plus />
      {t("New note", "新建笔记")}
    </button>
  )
  return (
    <section className="notes">
      {dialog === "new" && (
        <Modal title={t("New note", "新建笔记")} close={closeDialog}>
          <div className="stack noteChoices">
            <button onClick={() => setDialog("templates")}>
              <LayoutTemplate />
              <span>
                {t("Choose a template", "选择模板")}
                <small>
                  {t(
                    "Pick or create a template to guide the AI.",
                    "选择或创建模板，让 AI 按你的要求生成笔记。",
                  )}
                </small>
              </span>
            </button>
            {r.transcript.text ? (
              <button
                disabled={busy}
                onClick={() => void generateNote("meeting_summary")}
              >
                <Feather />
                <span>
                  {llm
                    ? t("Generate AI summary", "生成 AI 摘要")
                    : t("Set up language model", "配置语言模型")}
                  <small>
                    {busy
                      ? t(
                          "Wait for the current job to finish.",
                          "请等待当前任务完成。",
                        )
                      : t(
                          "Summarize the transcript using your note settings.",
                          "按你的笔记设置生成转写摘要。",
                        )}
                  </small>
                  {llm && connectionWarning(llm, t) && (
                    <small className="danger">
                      {connectionWarning(llm, t)}
                    </small>
                  )}
                </span>
              </button>
            ) : (
              <button
                disabled={busy}
                onClick={() => {
                  closeDialog()
                  transcribe()
                }}
              >
                <AudioLines />
                <span>
                  {activeProfile(prefs.speech)
                    ? t("Transcribe", "转写")
                    : t("Set up speech model", "配置语音识别模型")}
                  <small>
                    {t(
                      "AI notes need a transcript first.",
                      "生成 AI 笔记需要先转写录音。",
                    )}
                  </small>
                </span>
              </button>
            )}
            <button
              onClick={() => {
                closeDialog()
                void navigate(blankNotePage(r, untitled)).catch(report)
              }}
            >
              <FileText />
              <span>
                {t("Write a blank note", "写空白笔记")}
                <small>
                  {t("Start writing without AI.", "手动记录，无需 AI。")}
                </small>
              </span>
            </button>
          </div>
        </Modal>
      )}
      {dialog === "templates" && (
        <Templates
          prefs={prefs}
          close={closeDialog}
          setup={settings}
          unavailable={
            !r.transcript.text
              ? t("Transcribe first to generate notes.", "先转写，再生成笔记。")
              : busy
                ? t(
                    "Wait for the current job to finish.",
                    "请等待当前任务完成。",
                  )
                : ""
          }
          generate={generateNote}
        />
      )}
      <header>
        <h2>
          {t("Notes", "笔记")}
          {r.notes.length > 0 && (
            <span className="noteCount">{r.notes.length}</span>
          )}
        </h2>
        {r.notes.length > 0 && newNote}
      </header>
      {r.notes.length ? (
        <div className="noteGrid">
          {r.notes.map((n) => (
            <button
              key={n.id}
              className="noteCard"
              onClick={() => void navigate({ mode: "note-view", noteId: n.id })}
            >
              {n.model ? <Feather aria-hidden /> : <FileText aria-hidden />}
              <span className="cardTitle">{n.title.trim() || untitled}</span>
              <span className="cardPreview">
                {preview(n.body) || t("Empty note", "空白笔记")}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="emptyNotes">
          <div className="emptyNotesIcon">
            <NotebookPen />
          </div>
          <h3>
            {generating
              ? t("Writing your note…", "正在撰写笔记…")
              : t("No notes yet", "暂无笔记")}
          </h3>
          {!generating && (
            <p>
              {r.transcript.text
                ? t(
                    "Choose a template, generate an AI summary, or write your own note.",
                    "选择模板、生成 AI 摘要，或自己写笔记。",
                  )
                : t(
                    "Write a note now or transcribe this recording to generate notes with AI.",
                    "直接写笔记，或先转写录音再用 AI 生成笔记。",
                  )}
            </p>
          )}
          {newNote}
        </div>
      )}
    </section>
  )
}
