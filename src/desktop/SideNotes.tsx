import { useEffectEvent, useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight, Pencil, Trash2, X } from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import { MarkdownContent } from "@/components/documents/MarkdownContent"
import {
  call,
  client,
  report,
  refreshLibrary,
  useText,
  type RecordingData,
  type SideNote,
  type Segment,
} from "./api"
import { Icon } from "./controls"
import { notePreview } from "./notePreview"
import { resolveUnsaved } from "./unsaved"

type Draft = {
  id: string
  row?: number
  segment?: Segment
  previous?: SideNote
  body: string
}

export async function writeSideNote(
  { id, previous, row, segment }: Draft,
  body?: string,
) {
  const saved = await call("edit_side_note", {
    id,
    edit: { previous, row, segment, body },
  })
  client.setQueryData<RecordingData>(["detail", id], (data) => {
    if (!data) return data
    const notes = data.side_notes.slice()
    if (previous) {
      const i = notes.findIndex((n) => n.id === previous.id)
      if (i < 0) return data
      if (saved) notes[i] = saved
      else notes.splice(i, 1)
    } else if (saved) notes.push(saved)
    return { ...data, side_notes: notes }
  })
  refreshLibrary()
  return saved
}

export function useSideEditor(autosave: boolean) {
  const t = useText()
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const latest = useRef<Draft | undefined>(undefined)
  const pending = useRef<Promise<boolean> | undefined>(undefined)
  const dirty = (d?: Draft) => !!d && d.body !== (d.previous?.body ?? "")
  function change(next?: Draft) {
    latest.current = next
    setDraft(next)
    setFailed(false)
  }
  function persist() {
    if (pending.current) return pending.current
    if (!dirty(latest.current)) return Promise.resolve(true)
    setSaving(true)
    const save = async () => {
      try {
        while (latest.current && dirty(latest.current)) {
          const d = latest.current
          if (!d.body.trim())
            throw new Error(
              t("Enter a side note or use Delete.", "请填写旁注或选择删除。"),
            )
          const saved = await writeSideNote(d, d.body)
          if (saved && latest.current)
            change({ ...latest.current, previous: saved })
        }
        return true
      } catch (error) {
        report(error)
        setFailed(true)
        return false
      } finally {
        setSaving(false)
        pending.current = undefined
      }
    }
    pending.current = Promise.resolve().then(save)
    return pending.current
  }
  const autosaveDraft = useEffectEvent(persist)
  useEffect(() => {
    if (!autosave || !dirty(draft) || !draft?.body.trim() || failed || saving)
      return
    const timer = setTimeout(() => void autosaveDraft(), 550)
    return () => clearTimeout(timer)
  }, [draft, autosave, failed, saving])
  async function close() {
    if (pending.current && !(await pending.current)) return false
    if (dirty(latest.current)) {
      const save = autosave && !failed && latest.current?.body.trim()
      if (
        !(await (save
          ? persist()
          : resolveUnsaved(
              t,
              t("Save changes to this side note?", "保存对此旁注的更改吗？"),
              persist,
            )))
      )
        return false
    }
    change()
    return true
  }
  async function open(r: RecordingData, row?: number, previous?: SideNote) {
    if (!(await close())) return
    change({
      id: r.id,
      row,
      segment: row === undefined ? undefined : r.transcript.segments[row],
      previous,
      body: previous?.body ?? "",
    })
  }
  async function remove() {
    if (
      !draft?.previous ||
      saving ||
      !(await confirm(t("Delete this side note?", "删除这条旁注？"), {
        kind: "warning",
      }))
    )
      return
    if (latest.current?.previous?.id !== draft.previous.id) return
    if (pending.current) await pending.current
    if (!latest.current) return
    await writeSideNote(latest.current)
    change()
  }
  return {
    draft,
    dirty: dirty(draft),
    saving,
    failed,
    persist,
    open,
    close,
    remove,
    change,
  }
}

export type SideEditor = ReturnType<typeof useSideEditor>
export function SideField({
  editor,
  note,
  editing,
  edit,
  highlight,
  showFull,
}: {
  editor: SideEditor
  note?: SideNote
  editing: boolean
  edit: () => void
  highlight?: React.ReactNode
  showFull: boolean
}) {
  const t = useText()
  const { draft, change, saving, failed, dirty } = editor
  if (editing && draft)
    return (
      <div className="sideField sideEdit">
        <textarea
          autoFocus
          aria-label={t("Side note", "旁注")}
          placeholder={t("Note about this moment…", "记下这一刻的想法…")}
          rows={1}
          value={draft.body}
          onChange={(e) => change({ ...draft, body: e.target.value })}
        />
        <footer>
          {draft.previous && (
            <Icon
              disabled={saving}
              label={t("Delete side note", "删除旁注")}
              onClick={() => void editor.remove().catch(report)}
            >
              <Trash2 />
            </Icon>
          )}
          <small role="status">
            {saving
              ? t("Saving…", "正在保存…")
              : failed
                ? t("Save failed", "保存失败")
                : dirty
                  ? t("Unsaved", "未保存")
                  : draft.previous
                    ? t("Saved", "已保存")
                    : ""}
          </small>
          {dirty && (
            <button
              className="link"
              disabled={saving || !draft.body.trim()}
              onClick={() => void editor.persist()}
            >
              {t("Save", "保存")}
            </button>
          )}
          <Icon
            disabled={saving}
            label={t("Close editor", "关闭编辑器")}
            onClick={() => void editor.close()}
          >
            <X />
          </Icon>
        </footer>
      </div>
    )
  if (!note) return null
  return (
    <div className="sideField sideRead">
      {showFull || highlight ? (
        <div className="prose">
          {highlight ?? <MarkdownContent>{note.body}</MarkdownContent>}
        </div>
      ) : (
        <NotePreview key={note.id} body={note.body} />
      )}
      <Icon label={t("Edit side note", "编辑旁注")} onClick={edit}>
        <Pencil />
      </Icon>
    </div>
  )
}

function NotePreview({ body }: { body: string }) {
  const t = useText()
  const [expanded, setExpanded] = useState(false)
  const label = expanded
    ? t("Collapse side note", "收起旁注")
    : t("Expand side note", "展开旁注")
  return (
    <>
      <button
        type="button"
        className="plain sideToggle"
        aria-expanded={expanded}
        aria-label={expanded ? label : undefined}
        title={label}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronDown /> : <ChevronRight />}
        {!expanded && (
          <span>{notePreview(body) || t("Side note", "旁注")}</span>
        )}
      </button>
      {expanded && (
        <div className="prose">
          <MarkdownContent>{body}</MarkdownContent>
        </div>
      )}
    </>
  )
}
