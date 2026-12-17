import { Templates } from "./Templates"
import { lazy, Suspense, useState, useEffect, useCallback, useRef } from "react"
import {
  Plus,
  NotebookPen,
  Trash2,
  LayoutTemplate,
  Maximize2,
  Minimize2,
} from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import {
  type RecordingData,
  type Settings,
  type Note,
  call,
  client,
  useText,
  refresh,
  report,
} from "./api"
import { Icon, Picker } from "./controls"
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
export function Notes({
  r,
  prefs,
  note,
  choose,
  generate,
  settings,
  editor,
  guard,
  expanded,
  expand,
}: {
  r: RecordingData
  prefs: Settings
  note?: Note
  choose: (id: string) => void
  generate: (kind: string) => void
  settings: () => void
  editor: ReturnType<typeof useDraft>
  guard: () => Promise<boolean>
  expanded: boolean
  expand: () => void
}) {
  const t = useText()
  const [templates, showTemplates] = useState(false)
  const [creating, setCreating] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const newNoteId = useRef<string | null>(null)
  const { draft, change, persist, saving } = editor
  const current = draft?.note.id === note?.id ? draft?.note : note
  const untitled = t("Untitled note", "无标题笔记")
  const titles = r.notes.map(
    (n) => (n.id === current?.id ? current.title : n.title).trim() || untitled,
  )
  useEffect(() => {
    if (current?.id === newNoteId.current) {
      titleInput.current?.select()
      newNoteId.current = null
    }
  }, [current?.id])
  const update = (patch: Partial<Note>) => {
    if (current) change({ record: r.id, note: { ...current, ...patch } })
  }
  async function create() {
    if (creating) return
    setCreating(true)
    try {
      if (!(await guard())) return
      const used = new Set(titles)
      let title = untitled
      for (let i = 2; used.has(title); i++) title = `${untitled} ${i}`
      const id = await saveNote({
        record: r.id,
        note: { id: "", title, model: "", body: "" },
      })
      newNoteId.current = id
      choose(id)
    } finally {
      setCreating(false)
    }
  }
  async function remove() {
    if (
      note &&
      (await confirm(t("Permanently delete this note?", "永久删除此笔记？"), {
        kind: "warning",
      }))
    ) {
      await call("delete_note", { id: r.id, note: note.id })
      change()
      choose("")
      refresh(r.id)
    }
  }
  const newNote = (
    <button
      className="newNote"
      disabled={creating}
      onClick={() => void create().catch(report)}
    >
      <Plus />
      {t("New note", "新建笔记")}
    </button>
  )
  return (
    <aside className="notes">
      {templates && (
        <Templates
          prefs={prefs}
          close={() => showTemplates(false)}
          setup={settings}
          unavailable={
            !r.transcript.text
              ? t("Transcribe first to generate notes.", "先转写，再生成笔记。")
              : r.job?.status === "running"
                ? t(
                    "Wait for the current job to finish.",
                    "请等待当前任务完成。",
                  )
                : ""
          }
          generate={async (kind) => {
            if (await guard()) {
              showTemplates(false)
              generate(kind)
            }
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
        {current && (
          <button
            className="link templatesLink"
            onClick={() => showTemplates(true)}
          >
            <LayoutTemplate />
            {t("Templates", "模板")}
          </button>
        )}
        {current && newNote}
        <Icon
          label={
            expanded
              ? t("Restore layout", "恢复布局")
              : t("Expand note", "展开笔记")
          }
          onClick={expand}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Icon>
      </header>
      {current ? (
        <>
          <div className="notechoice">
            <Picker
              label={t("Select note", "选择笔记")}
              value={current.id}
              options={r.notes.map((n, index) => [n.id, titles[index]])}
              onChange={async (id) => {
                if (await guard()) choose(id)
              }}
            />
            <Icon
              disabled={saving}
              label={t("Delete note", "删除笔记")}
              onClick={() => void remove().catch(report)}
            >
              <Trash2 />
            </Icon>
          </div>
          <input
            ref={titleInput}
            className="noteTitle"
            aria-label={t("Note title", "笔记标题")}
            placeholder={t("Untitled note", "无标题笔记")}
            value={current.title}
            onChange={(e) => update({ title: e.target.value })}
          />
          <div className="editor">
            <Suspense fallback={<p>{t("Loading editor…", "编辑器加载中…")}</p>}>
              <Editor
                key={current.id}
                markdown={current.body}
                placeholder={t("Write a note…", "记录想法…")}
                onChange={(body, initial) => {
                  if (!initial && body !== current.body) update({ body })
                }}
                contentEditableClassName="prose"
              />
            </Suspense>
          </div>
          <footer>
            <small>
              {saving
                ? t("Saving…", "正在保存…")
                : draft
                  ? t("Unsaved changes", "未保存")
                  : t("Saved", "已保存")}
            </small>
            {draft && (
              <button disabled={saving} onClick={() => void persist()}>
                {t("Save", "保存")}
              </button>
            )}
          </footer>
        </>
      ) : (
        <div className="options">
          <NotebookPen />
          <h3>{t("Start a note", "新建笔记")}</h3>
          {newNote}
          <button onClick={() => showTemplates(true)}>
            <LayoutTemplate />
            {t("Browse templates", "浏览模板")}
          </button>
        </div>
      )}
    </aside>
  )
}
