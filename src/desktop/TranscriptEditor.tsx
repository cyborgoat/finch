import { useLayoutEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  call,
  client,
  providerMessage,
  report,
  refreshLibrary,
  useText,
  type CorrectionTarget,
  type TranscriptEdit,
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

type Draft = {
  id: string
  target: CorrectionTarget
  original: string
  range?: [number, number]
}

export type OnCorrection = (
  revision: string | undefined,
  undone: boolean,
) => void

async function write(
  id: string,
  edits: TranscriptEdit[],
  committed?: OnCorrection,
) {
  const revision =
    edits.length === 1
      ? await call("edit_transcript", { id, edit: edits[0] })
      : await call("edit_transcript_batch", { id, edits })
  committed?.(revision ?? undefined, !!edits[0].undo)
  refreshLibrary()
  await client.invalidateQueries({ queryKey: ["detail", id] })
  const saved = client.getQueryData<RecordingData>(["detail", id])
  return (saved?.transcript.correction ?? null) === revision ? saved : undefined
}

// Offer a follow-up only for a short, isolated substitution.
function changedTerm(original: string, body: string) {
  const split = (s: string) =>
    s.match(/[\p{Script=Han}]|[\p{Script=Latin}\p{M}\d]+|./gsu) ?? []
  const old = split(original),
    current = split(body)
  let start = 0,
    end = 0
  const n = Math.min(old.length, current.length)
  while (start < n && old[start] === current[start]) start++
  while (end < n - start && old.at(-end - 1) === current.at(-end - 1)) end++
  const before = old
    .slice(start, old.length - end)
    .join("")
    .trim()
  const preferred = current
    .slice(start, current.length - end)
    .join("")
    .trim()
  if (
    before !== preferred &&
    [before, preferred].every((s) => /^[\p{L}\p{M}\d.'’-]{1,50}$/u.test(s))
  )
    return { before, preferred }
}

export function useTranscriptEditor(
  record: RecordingData | undefined,
  side: SideEditor,
) {
  const t = useText()
  const [variants, setVariants] = useState<{
    id: string
    before: string
    preferred: string
    undo?: () => void
  }>()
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
  async function save(
    id: string,
    edits: TranscriptEdit[],
    committed?: OnCorrection,
  ) {
    if (edits.some(({ body }) => !body.trim()))
      throw new Error(t("Enter transcript text.", "请输入转写文本。"))
    if (latest.current.side.draft && !(await latest.current.side.close()))
      return false
    const saved = await write(id, edits, committed)
    if (
      !saved ||
      saved.audio.file !== edits[0].target.audio ||
      !saved.transcript.correction
    )
      return
    const reverse: TranscriptEdit[] = []
    for (const { target, body } of edits) {
      const after = correctionTarget(saved, target.row)
      if ((after.segment?.text ?? after.text) !== body) return
      reverse.push({
        target: after,
        body: target.segment?.text ?? target.text!,
        undo: { correction: target.correction },
      })
    }
    const term = draft && changedTerm(draft.original, edits[0].body)
    function undo() {
      const state = latest.current
      if (
        state.record?.id !== id ||
        state.draft ||
        state.side.draft ||
        pending.current
      )
        return report(conflict)
      void write(id, reverse, committed).catch((e) =>
        report(providerMessage(String(e), t)),
      )
    }
    const notification = toast.success(t("Transcript updated", "转写已更新"), {
      duration: 10000,
      cancel: term && {
        label: t("Find other occurrences", "查找其他位置"),
        onClick: () => {
          const state = latest.current
          if (
            state.record?.id !== id ||
            state.record.transcript.correction !==
              saved.transcript.correction ||
            state.draft ||
            pending.current
          )
            return report(conflict)
          setVariants({ id, ...term })
        },
      },
      action: {
        label: t("Undo", "撤销"),
        onClick: undo,
      },
    })
    // A native dialog blocks the toast. Keep Undo available inside the review too.
    if (variants?.id === id)
      setVariants((current) =>
        current === variants
          ? {
              ...current,
              undo: () => {
                setVariants(undefined)
                toast.dismiss(notification)
                undo()
              },
            }
          : current,
      )
    return true
  }
  function commit(
    id: string,
    edits: TranscriptEdit[],
    committed?: OnCorrection,
  ): Promise<boolean> {
    if (pending.current) return pending.current
    setSaving(true)
    pending.current = save(id, edits, committed)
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
    if (!draft || draft.original === text.current) {
      setDraft(undefined)
      return Promise.resolve(true)
    }
    return commit(draft.id, [{ target: draft.target, body: text.current }])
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
  async function open(
    r: RecordingData,
    row?: number,
    range?: [number, number],
  ) {
    if (!(await close()) || !(await side.close())) return
    const target = correctionTarget(
      client.getQueryData<RecordingData>(["detail", r.id]) ?? r,
      row,
    )
    const original = target.segment?.text ?? target.text
    if (!original?.trim()) return
    text.current = original
    setDraft({ id: r.id, target, original, range })
  }
  function apply(
    r: RecordingData,
    changes: { row?: number; body: string }[],
    committed?: OnCorrection,
  ) {
    if (latest.current.record?.id !== r.id || !changes.length)
      throw new Error(conflict)
    if (latest.current.draft || pending.current)
      throw new Error(
        t("Finish editing the transcript first.", "请先完成当前转写编辑。"),
      )
    return commit(
      r.id,
      changes.map(({ row, body }) => ({
        target: correctionTarget(r, row),
        body,
      })),
      committed,
    )
  }
  return {
    draft,
    variants,
    setVariants,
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
  useLayoutEffect(() => {
    if (editor.draft?.range)
      area.current?.setSelectionRange(...editor.draft.range)
  }, [editor.draft])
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
