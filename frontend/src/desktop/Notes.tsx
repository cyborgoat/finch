import { Templates } from "./Templates"
import { lazy, Suspense, useState, useEffect, useCallback, useRef } from "react"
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
  call,
  client,
  useText,
  report,
} from "./api"
import { Menu } from "./controls"
const Editor = lazy(() =>
  import("@/components/documents/MdxEditorCore").then((m) => ({
    default: m.InitializedMDXEditor,
  })),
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

export function useDraft(autosave: boolean) {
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
          await saveNote(snapshot)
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
  }, [change])
  useEffect(() => {
    if (!autosave || !draft || failed || saving) return
    const timer = setTimeout(() => void persist(), 550)
    return () => clearTimeout(timer)
  }, [persist, draft, autosave, failed, saving])
  return { draft, saving, persist, change }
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
  | { mode: "note-view" | "note-edit"; noteId: string }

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
  const [templates, showTemplates] = useState(false)
  const [creating, setCreating] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const { draft, change, saving } = editor
  const editing = page.mode === "note-edit"
  const current =
    draft?.record === r.id && draft.note.id === note?.id ? draft.note : note
  const untitled = t("Untitled note", "无标题笔记")
  const busy = r.job?.status === "running"

  useEffect(() => {
    if (editing) titleInput.current?.select()
  }, [editing, note?.id])

  async function create() {
    if (creating) return
    setCreating(true)
    try {
      const used = new Set(r.notes.map((n) => n.title.trim() || untitled))
      let title = untitled
      for (let i = 2; used.has(title); i++) title = `${untitled} ${i}`
      const noteId = await saveNote({
        record: r.id,
        note: { id: "", title, model: "", body: "" },
      })
      await navigate({ mode: "note-edit", noteId })
    } finally {
      setCreating(false)
    }
  }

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
                  : draft
                    ? t("Unsaved changes", "未保存")
                    : t("Saved", "已保存")}
              </small>
              {draft && !prefs.autosave && (
                <button disabled={saving} onClick={() => void editor.persist()}>
                  {t("Save", "保存")}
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
        <div className="noteScroll" key={current.id + page.mode}>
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
              <Suspense fallback={<p>{t("Loading note…", "正在加载笔记…")}</p>}>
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
                            if (!initial && body !== current.body)
                              update({ body })
                          }
                        : undefined
                    }
                    contentEditableClassName="prose"
                  />
                )}
              </Suspense>
            </div>
          </article>
        </div>
      </section>
    )
  }

  const generating = busy && r.job?.stage === "note"
  const newNote = (
    <button
      className={r.notes.length ? "primary" : "link"}
      disabled={creating}
      onClick={() => void create().catch(report)}
    >
      <Plus />
      {r.notes.length
        ? t("New note", "新建笔记")
        : t("Write a blank note", "写空白笔记")}
    </button>
  )
  return (
    <section className="notes">
      {templates && (
        <Templates
          prefs={prefs}
          close={() => showTemplates(false)}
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
          generate={async (kind) => {
            showTemplates(false)
            await generate(kind)
          }}
        />
      )}
      <header>
        <h2>
          {t("Notes", "笔记")}
          {r.notes.length > 0 && (
            <span className="noteCount">{r.notes.length}</span>
          )}
        </h2>
        {r.notes.length > 0 && (
          <>
            <button onClick={() => showTemplates(true)}>
              <LayoutTemplate />
              {t("Templates", "模板")}
            </button>
            {newNote}
          </>
        )}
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
          {!generating &&
            (r.transcript.text ? (
              <>
                <p>
                  {t(
                    "Choose a template to generate your first note from this transcript.",
                    "选择模板，根据转写文本生成第一篇笔记。",
                  )}
                </p>
                <button className="primary" onClick={() => showTemplates(true)}>
                  <LayoutTemplate />
                  {t("Choose a template", "选择模板")}
                </button>
              </>
            ) : (
              <>
                <p>
                  {t(
                    "Transcribe this recording first, then choose a template to generate a note.",
                    "先转写这条录音，再选择模板生成笔记。",
                  )}
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={transcribe}
                >
                  <AudioLines />
                  {prefs.speech.length
                    ? t("Transcribe", "转写")
                    : t("Set up transcription", "配置转写")}
                </button>
              </>
            ))}
          {newNote}
        </div>
      )}
    </section>
  )
}
