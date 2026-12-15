import { QuickProfile } from "./Profiles"
import { lazy, Suspense, useState, useEffect, useCallback } from "react"
import { Plus, NotebookPen, Trash2, Sparkles, FileText } from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import {
  type RecordingData,
  type Settings,
  type Note,
  call,
  useText,
  refresh,
  report,
} from "./api"
import { Icon, Menu } from "./controls"
const Editor = lazy(() =>
  import("@/components/documents/MdxEditorCore").then((m) => ({
    default: m.InitializedMDXEditor,
  })),
)
export type Draft = { record: string; note: Note }
export function useDraft(autosave: boolean) {
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(false)
  const [failed, fail] = useState(false)
  const persist = useCallback(async () => {
    if (!draft || saving) return
    setSaving(true)
    try {
      await call("save_note", { id: draft.record, note: draft.note })
      refresh(draft.record)
      setDraft((d) => (d === draft ? undefined : d))
      fail(false)
    } catch (e) {
      report(e)
      fail(true)
    } finally {
      setSaving(false)
    }
  }, [draft, saving])
  useEffect(() => {
    if (!autosave || !draft || failed || saving) return
    const timer = setTimeout(() => void persist(), 550)
    return () => clearTimeout(timer)
  }, [persist, draft, autosave, failed, saving])
  return {
    draft,
    saving,
    persist,
    change: (d?: Draft) => {
      fail(false)
      setDraft(d)
    },
  }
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
}: {
  r: RecordingData
  prefs: Settings
  note?: Note
  choose: (id: string) => void
  generate: (kind: string) => void
  settings: () => void
  editor: ReturnType<typeof useDraft>
  guard: () => Promise<boolean>
}) {
  const t = useText()
  const { draft, change, persist, saving } = editor
  const current = draft?.note.id === note?.id ? draft?.note : note
  const update = (patch: Partial<Note>) => {
    if (current) change({ record: r.id, note: { ...current, ...patch } })
  }
  async function create() {
    if (!(await guard())) return
    const id = await call("save_note", {
      id: r.id,
      note: {
        id: "",
        title: t("Untitled note", "无标题笔记"),
        model: "",
        body: "",
      },
    })
    refresh(r.id)
    choose(id)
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
  const options = (
    <>
      <button onClick={() => void create().catch(report)}>
        <FileText />
        {t("Blank note", "空白笔记")}
      </button>
      {prefs.llm[0]?.model ? (
        <>
          <QuickProfile kind="llm" profiles={prefs.llm} />
          <small>
            {t("Generate with", "生成模型")} {prefs.llm[0]?.model}
          </small>
          {[
            ["meeting_summary", t("Meeting summary", "会议摘要")],
            ["action_items", t("Action items", "待办事项")],
            ["key_decisions", t("Key decisions", "关键决策")],
            ["follow_up_email", t("Follow-up email", "跟进邮件")],
          ].map(([kind, label]) => (
            <button
              key={kind}
              disabled={!r.transcript.text || r.job?.status === "running"}
              onClick={() =>
                void guard().then((ok) => {
                  if (ok) generate(kind)
                })
              }
            >
              <Sparkles />
              {label}
            </button>
          ))}
          {!r.transcript.text && (
            <small>
              {t("Transcribe first to generate notes.", "先转写，再生成笔记。")}
            </small>
          )}
        </>
      ) : (
        <button onClick={settings}>
          <Sparkles />
          {t("Set up AI notes", "配置 AI 笔记")}
        </button>
      )}
    </>
  )
  return (
    <aside className="notes">
      <header>
        <h2>{t("Notes", "笔记")}</h2>
        <Menu label={t("New note", "新建笔记")} icon={<Plus />}>
          {options}
        </Menu>
      </header>
      {current ? (
        <>
          <div className="notechoice">
            <select
              aria-label={t("Select note", "选择笔记")}
              value={current.id}
              onChange={async (e) => {
                const id = e.target.value
                if (await guard()) choose(id)
              }}
            >
              {r.notes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title || t("Untitled note", "无标题笔记")}
                </option>
              ))}
            </select>
            <Icon
              disabled={saving}
              label={t("Delete note", "删除笔记")}
              onClick={() => void remove().catch(report)}
            >
              <Trash2 />
            </Icon>
          </div>
          <input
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
          {options}
        </div>
      )}
    </aside>
  )
}
