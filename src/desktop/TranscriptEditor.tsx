import { useLayoutEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  call,
  client,
  providerMessage,
  report,
  useText,
  type CorrectionTarget,
  type RecordingData,
} from "./api"
import { resolveUnsaved } from "./unsaved"
import type { SideEditor } from "./SideNotes"

export function correctionTarget(
  record: RecordingData,
  row?: number,
): CorrectionTarget {
  const { audio, transcript } = record
  return {
    audio: audio.file,
    correction: transcript.correction,
    ...(row === undefined
      ? { text: transcript.text }
      : { row, segment: transcript.segments[row] }),
  }
}

type Draft = { id: string; target: CorrectionTarget; original: string }

async function write(
  id: string,
  target: CorrectionTarget,
  body: string,
  undo?: { correction?: string },
) {
  await call("edit_transcript", { id, edit: { target, body, undo } })
  void client.invalidateQueries({ queryKey: ["library"] })
  await client.invalidateQueries({ queryKey: ["detail", id] })
  return client.getQueryData<RecordingData>(["detail", id])
}

export function useTranscriptEditor(
  record: RecordingData | undefined,
  side: SideEditor,
) {
  const t = useText()
  const [draft, setDraft] = useState<Draft>()
  // Keep typing local to the row even on a recording with thousands of turns.
  const text = useRef("")
  const pending = useRef<Promise<boolean> | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const latest = useRef({ draft, record, side })
  useLayoutEffect(() => {
    latest.current = { draft, record, side }
  })
  const conflict = t(
    "The transcript changed. Review the current text and try again.",
    "转写已更改，请核对当前内容后重试。",
  )
  function cancel() {
    if (!pending.current) setDraft(undefined)
  }
  async function save({ id, target, original }: Draft, body: string) {
    if (!body.trim())
      throw new Error(t("Enter transcript text.", "请输入转写文本。"))
    if (body === original) return
    if (latest.current.side.draft && !(await latest.current.side.close()))
      return false
    const saved = await write(id, target, body)
    if (
      !saved ||
      saved.audio.file !== target.audio ||
      !saved.transcript.correction
    )
      return
    const after = correctionTarget(saved, target.row)
    if ((after.segment?.text ?? after.text) !== body) return
    toast.success(t("Transcript updated", "转写已更新"), {
      duration: 10000,
      action: {
        label: t("Undo", "撤销"),
        onClick: () => {
          const state = latest.current
          if (
            state.record?.id !== id ||
            state.draft ||
            state.side.draft ||
            pending.current
          )
            return report(conflict)
          void write(id, after, original, {
            correction: target.correction,
          }).catch((e) => report(providerMessage(String(e), t)))
        },
      },
    })
    return true
  }
  function commit(edit: Draft, body: string): Promise<boolean> {
    if (pending.current) return pending.current
    setSaving(true)
    pending.current = save(edit, body)
      .then((ok) => {
        if (ok === false) return false
        setDraft(undefined)
        return true
      })
      .catch((e) => {
        report(providerMessage(String(e), t))
        return false
      })
      .finally(() => {
        pending.current = undefined
        setSaving(false)
      })
    return pending.current
  }
  function persist() {
    if (pending.current) return pending.current
    return draft ? commit(draft, text.current) : Promise.resolve(true)
  }
  async function close() {
    if (pending.current) return pending.current
    if (!draft) return true
    if (
      text.current !== draft.original &&
      !(await resolveUnsaved(
        t,
        t("Save transcript changes?", "保存转写更改吗？"),
        persist,
      ))
    )
      return false
    setDraft(undefined)
    return true
  }
  async function open(r: RecordingData, row?: number) {
    if (!(await close()) || !(await side.close())) return
    const target = correctionTarget(
      client.getQueryData<RecordingData>(["detail", r.id]) ?? r,
      row,
    )
    const original = target.segment?.text ?? target.text
    if (!original?.trim()) return
    text.current = original
    setDraft({ id: r.id, target, original })
  }
  function apply(r: RecordingData, row: number, body: string) {
    if (latest.current.draft || pending.current)
      throw new Error(
        t("Finish editing the transcript first.", "请先完成当前转写编辑。"),
      )
    return commit(
      {
        id: r.id,
        target: correctionTarget(r, row),
        original: r.transcript.segments[row].text,
      },
      body,
    )
  }
  return {
    draft,
    saving,
    cancel,
    close,
    persist,
    open,
    apply,
    update: (value: string) => {
      text.current = value
    },
  }
}

export type TranscriptEditor = ReturnType<typeof useTranscriptEditor>

export function TranscriptField({ editor }: { editor: TranscriptEditor }) {
  const t = useText()
  const area = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(editor.draft!.original)
  useLayoutEffect(() => {
    if (!area.current) return
    area.current.style.height = "auto"
    area.current.style.height = area.current.scrollHeight + 2 + "px"
  }, [value])
  return (
    <div className="transcriptEdit">
      <textarea
        ref={area}
        autoFocus
        rows={1}
        aria-label={t("Edit transcript", "编辑转写")}
        value={value}
        readOnly={editor.saving}
        onChange={(e) => {
          setValue(e.target.value)
          editor.update(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === "Escape") {
            e.preventDefault()
            e.stopPropagation()
            editor.cancel()
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void editor.persist()
          }
        }}
      />
      <footer>
        <button
          disabled={editor.saving}
          className="plain"
          onClick={editor.cancel}
        >
          {t("Cancel", "取消")}
        </button>
        <button
          disabled={editor.saving || !value.trim()}
          className="primary"
          onClick={() => void editor.persist()}
        >
          {t("Save", "保存")}
        </button>
      </footer>
    </div>
  )
}
