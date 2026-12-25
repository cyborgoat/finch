import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Maximize2, Minimize2, X } from "lucide-react"
import { Divider, Icon } from "./controls"
import { useText, report, type Note, type RecordingData } from "./api"
import { sameNote, type Origin, type Proposal } from "./proposals"
import type { NotesPage, useDraft } from "./Notes"
import type { TranscriptEditor } from "./TranscriptEditor"
import { writeSideNote, type SideEditor } from "./SideNotes"

function readLayout(key: string) {
  try {
    return localStorage.getItem("finch.chat." + key)
  } catch {
    return null
  }
}

export function useDock() {
  const [open, show] = useState(() => readLayout("open") === "1")
  const [full, expand] = useState(false)
  const [width, size] = useState(() =>
    Math.min(640, Math.max(330, Number(readLayout("width")) || 380)),
  )
  useEffect(() => {
    try {
      localStorage.setItem("finch.chat.open", open ? "1" : "0")
      localStorage.setItem("finch.chat.width", String(width))
    } catch {
      /* In-memory layout still works. */
    }
  }, [open, width])
  function toggle() {
    show(!open)
    expand(false)
  }
  function reveal() {
    expand(false)
    if ((document.querySelector(".workArea")?.clientWidth ?? 0) < 820)
      show(false)
  }
  return { open, full, width, expand, size, show, toggle, reveal }
}

export function DockHeader({ dock }: { dock: ReturnType<typeof useDock> }) {
  const t = useText()
  return (
    <>
      {!dock.full && (
        <Divider
          resize={(delta) =>
            dock.size((w) => Math.min(640, Math.max(330, w - delta)))
          }
        />
      )}
      <header className="dockHeader">
        <strong>{t("Chat", "对话")}</strong>
        <Icon
          label={
            dock.full
              ? t("Dock chat", "停靠对话")
              : t("Expand chat", "展开对话")
          }
          onClick={() => dock.expand(!dock.full)}
        >
          {dock.full ? <Minimize2 /> : <Maximize2 />}
        </Icon>
        <Icon label={t("Close chat", "关闭对话")} onClick={dock.toggle}>
          <X />
        </Icon>
      </header>
    </>
  )
}

export type Assistant = ReturnType<typeof useAssistant>
export type NoteBridge = { insert: (body: string) => boolean }

export function useAssistant(
  record: RecordingData | undefined,
  current: Note | undefined,
  editor: ReturnType<typeof useDraft>,
  side: SideEditor,
  corrections: TranscriptEditor,
  dock: ReturnType<typeof useDock>,
  open: (page: NotesPage) => Promise<boolean>,
  reveal: (row: number) => void,
) {
  const t = useText()
  const bridge = useRef<NoteBridge>(null)
  const [version, bump] = useState(0)
  const state = useRef({ record, current, editor, side })
  useLayoutEffect(() => {
    state.current = { record, current, editor, side }
  })
  const conflict = t(
    "The target changed. Review it and ask again.",
    "目标已更改，请核对后重新提问。",
  )
  function undo(action: () => Promise<void>) {
    toast.success(t("Change applied", "已应用更改"), {
      duration: 10000,
      action: {
        label: t("Undo", "撤销"),
        onClick: () => void action().catch(report),
      },
    })
  }
  function replace(before: Note, body: string, undone?: () => void) {
    if (!record || !sameNote(before, current) || editor.saving)
      throw new Error(conflict)
    const after = { ...before, body }
    editor.change({ record: record.id, note: after })
    bump((v) => v + 1)
    dock.reveal()
    undo(async () => {
      const { current: now, editor: e, record: r } = state.current
      if (
        record.id !== r?.id ||
        !now ||
        e.saving ||
        !sameNote({ ...after, id: after.id || now.id }, now)
      )
        throw new Error(conflict)
      e.change({ record: r.id, note: { ...now, body: before.body } })
      bump((v) => v + 1)
      undone?.()
    })
  }
  function canApply(origin: Origin, c: Proposal) {
    if (
      !record ||
      origin.record.id !== record.id ||
      origin.record.audio.file !== record.audio.file
    )
      return false
    if (c.target === "new") return true
    if (c.target === "note")
      return !editor.saving && sameNote(origin.note, current)
    const row =
      c.target === "transcript" ? origin.row : Number(c.target.slice(1)) - 1
    if (
      row === undefined ||
      !record.transcript.segments[row] ||
      JSON.stringify(origin.record.transcript.segments[row]) !==
        JSON.stringify(record.transcript.segments[row])
    )
      return false
    if (c.target === "transcript")
      return (
        !!origin.timestamp &&
        origin.record.transcript.correction === record.transcript.correction
      )
    return (
      JSON.stringify(origin.record.side_notes.find((n) => n.row === row)) ===
        JSON.stringify(record.side_notes.find((n) => n.row === row)) &&
      !(side.draft?.row === row && (side.dirty || side.saving))
    )
  }
  async function apply(
    origin: Origin,
    c: Proposal,
    model: string,
    undone: () => void,
  ) {
    if (!record || !canApply(origin, c)) throw new Error(conflict)
    if (c.target === "transcript") {
      return corrections.apply(
        origin.record,
        [{ row: origin.row, body: c.body }],
        (_, reverted) => {
          if (reverted) undone()
        },
      )
    }
    if (c.target === "new") {
      const initial = {
        id: "",
        title: c.title?.trim() || t("AI note", "AI 笔记"),
        model,
        body: c.body,
      }
      if (
        !(await open({
          mode: "note",
          noteId: "",
          draftKey: crypto.randomUUID(),
          initial,
          fromChat: true,
        }))
      )
        return false
      dock.reveal()
      undo(async () => {
        if (state.current.current !== initial || state.current.editor.draft)
          throw new Error(conflict)
        if (await open({ mode: "notes-grid" })) undone()
      })
    } else if (c.target === "note") {
      const note = origin.note
      if (!note) throw new Error(conflict)
      replace(note, c.body, undone)
    } else {
      const row = Number(c.target.slice(1)) - 1
      const previous = origin.record.side_notes.find((n) => n.row === row)
      const segment = origin.record.transcript.segments[row]
      if (side.draft?.row === row) side.change()
      const saved = await writeSideNote(
        { id: record.id, previous, row, segment, body: c.body },
        c.body,
      )
      if (!saved) throw new Error(conflict)
      undo(async () => {
        if (
          state.current.record?.id !== record.id ||
          state.current.side.draft?.row === row
        )
          throw new Error(conflict)
        await writeSideNote(
          { id: record.id, previous: saved, body: saved.body },
          previous?.body,
        )
        undone()
      })
    }
    return true
  }
  function append(body: string) {
    try {
      if (current)
        replace(current, [current.body, body].filter(Boolean).join("\n\n"))
    } catch (error) {
      report(error)
    }
  }
  function insert(body: string) {
    if (!bridge.current?.insert(body))
      return report(
        t(
          "Place the cursor in the note editor first.",
          "请先将光标放在笔记编辑器中。",
        ),
      )
    dock.reveal()
  }
  return {
    canApply,
    applyCorrections: corrections.apply,
    correcting:
      !!corrections.draft ||
      corrections.saving ||
      record?.job?.status === "running",
    current,
    bridge,
    version,
    apply,
    append,
    insert,
    reveal,
  }
}
