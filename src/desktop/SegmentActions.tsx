import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Play } from "lucide-react"
import { confirm } from "@tauri-apps/plugin-dialog"
import { toast } from "sonner"
import {
  call,
  clock,
  providerMessage,
  refresh,
  report,
  useText,
  type RecordingData,
  type Settings,
} from "./api"
import { Modal, Picker } from "./controls"
import { labels } from "./labels"
import { difference } from "./ChangeReview"
import { correctionTarget, type TranscriptEditor } from "./TranscriptEditor"
import { Progress } from "./Progress"
import { pausePlayback } from "./Player"

type Props = {
  record: RecordingData
  close: () => void
  seek: (at: number, end: number) => void
}
export function Identify({ record, close, seek }: Props) {
  const t = useText()
  const { id } = record
  const audio = record.audio.file
  const correction = record.transcript.correction
  const [selected, set] = useState<number[]>([])
  const [saving, save] = useState(false)
  const [error, fail] = useState("")
  const matches = useQuery({
    queryKey: ["identify", id, audio, correction],
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const request = crypto.randomUUID()
      const cancel = () =>
        void call("cancel_interactive", { id, request }).catch(report)
      signal.addEventListener("abort", cancel, { once: true })
      try {
        return await call("identify_saved", { id, audio, correction, request })
      } finally {
        signal.removeEventListener("abort", cancel)
      }
    },
  })
  async function apply() {
    save(true)
    try {
      const edits = (matches.data ?? [])
        .filter((_, i) => selected.includes(i))
        .map(({ source, old, name, count, start, end }) => ({
          source,
          old,
          name,
          count,
          start,
          end,
          audio,
          correction,
        }))
      const revision = await call("apply_speakers", { id, edits })
      refresh(id)
      close()
      toast.success(t("Speakers updated", "已更新说话人"), {
        duration: 10000,
        action: {
          label: t("Undo", "撤销"),
          onClick: () =>
            void call("undo_speaker", { id, revision })
              .then(() => refresh(id))
              .catch((e) => report(providerMessage(String(e), t))),
        },
      })
    } catch (e) {
      fail(String(e))
      save(false)
    }
  }
  return (
    <Modal
      title={t(...labels.identify)}
      close={() => {
        if (!saving) close()
      }}
    >
      <div className="stack">
        {matches.isPending && (
          <Progress label={t("Matching voices locally", "正在本机匹配声纹")} />
        )}
        {matches.data?.length === 0 && (
          <p>{t("No new confident matches.", "未发现新的高置信度匹配。")}</p>
        )}
        {matches.data?.map((item, i) => (
          <div className="voiceItem" key={i}>
            <label className="check">
              <input
                type="checkbox"
                checked={selected.includes(i)}
                disabled={saving}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...selected, i]
                      : selected.filter((v) => v !== i),
                  )
                }
              />
              {item.old} → {item.name}
            </label>
            <small>{t(item.count + " segments", item.count + " 个片段")}</small>
            <button className="plain" onClick={() => seek(...item.preview)}>
              <Play />
              {clock(item.preview[0])}
            </button>
          </div>
        ))}
        {(error || matches.error) && (
          <p className="danger">
            {providerMessage(error || String(matches.error), t)}
          </p>
        )}
        <footer>
          <button disabled={saving} onClick={close}>
            {t("Cancel", "取消")}
          </button>
          <button
            className="primary"
            disabled={!selected.length || saving}
            onClick={() => void apply()}
          >
            {t("Apply selected", "应用所选项")}
          </button>
        </footer>
      </div>
    </Modal>
  )
}

export function RetrySegment({
  record,
  row,
  prefs,
  editor,
  close,
  seek,
}: Props & { row: number; prefs: Settings; editor: TranscriptEditor }) {
  const t = useText()
  const { id } = record
  const segment = record.transcript.segments[row]
  const [model, pick] = useState(prefs.speech[0]?.id)
  const profile = prefs.speech.find((p) => p.id === model)
  const pending = useRef<string | undefined>(undefined)
  const [loading, wait] = useState(false)
  const [proposal, change] = useState<string>()
  const [editing, edit] = useState(false)
  const suggested = useRef<string | undefined>(undefined)
  async function dismiss() {
    if (editor.saving) return
    if (
      editing &&
      proposal !== suggested.current &&
      !(await confirm(
        t(
          "Discard your changes to the proposed text?",
          "放弃对建议文本的修改？",
        ),
        { kind: "warning" },
      ))
    )
      return
    close()
  }
  const [error, fail] = useState("")
  const diff =
    proposal !== undefined && !editing
      ? difference(segment.text, proposal)
      : undefined
  useEffect(
    () => () => {
      const request = pending.current
      pending.current = undefined
      if (request)
        void call("cancel_retranscription", { id, request }).catch(report)
    },
    [id],
  )
  async function retry() {
    if (pending.current || !profile) return
    const request = crypto.randomUUID()
    pending.current = request
    wait(true)
    fail("")
    pausePlayback()
    edit(false)
    try {
      const text = await call("retranscribe_segment", {
        id,
        profile,
        target: correctionTarget(record, row),
        request,
      })
      if (pending.current === request) {
        suggested.current = text
        change(text)
      }
    } catch (e) {
      if (pending.current === request) fail(providerMessage(String(e), t))
    } finally {
      if (pending.current === request) {
        pending.current = undefined
        wait(false)
      }
    }
  }
  return (
    <Modal title={t(...labels.retrySegment)} close={() => void dismiss()}>
      <div className="stack">
        <header>
          <strong>{segment.speaker}</strong>
          <button onClick={() => seek(segment.start, segment.end)}>
            <Play />
            {clock(segment.start)} – {clock(segment.end)}
          </button>
        </header>
        {segment.approximate && (
          <small>
            {t(
              "Estimated timing. Play the segment to check the boundaries.",
              "时间为估算值，请试听片段确认范围。",
            )}
          </small>
        )}
        <fieldset disabled={loading || editor.saving || editing}>
          <Picker
            label={t("Speech model", "语音模型")}
            showLabel
            options={prefs.speech.map((p) => [p.id, p.name, p.model] as const)}
            value={model}
            onChange={(id) => {
              pick(id)
              edit(false)
              change(undefined)
              fail("")
            }}
          />
        </fieldset>
        <section className="changeReview">
          <small>{t("Original", "原文")}</small>
          <div className="changeBefore">
            {diff?.highlighted[0] ?? segment.text}
          </div>
          {diff && !editing && (
            <>
              <header>
                <small>{t("Proposed text", "建议文本")}</small>
                <button
                  className="plain"
                  disabled={loading || editor.saving}
                  onClick={() => edit(true)}
                >
                  {t("Edit", "编辑")}
                </button>
              </header>
              <div className="changeAfter">
                {proposal === segment.text
                  ? t("No changes", "无更改")
                  : diff.highlighted[1]}
              </div>
            </>
          )}
        </section>
        {editing && proposal !== undefined && (
          <label>
            {t("Proposed text", "建议文本")}
            <textarea
              rows={4}
              value={proposal}
              disabled={loading || editor.saving}
              onChange={(e) => change(e.target.value)}
            />
          </label>
        )}
        {loading && (
          <Progress label={t("Transcribing segment", "正在转写片段")} />
        )}
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button disabled={editor.saving} onClick={() => void dismiss()}>
            {t("Cancel", "取消")}
          </button>
          {!editing && (
            <button
              disabled={!profile || loading || editor.saving}
              className={diff ? "" : "primary"}
              onClick={() => void retry()}
            >
              {diff ? t("Try again", "重试") : t("Transcribe", "转写")}
            </button>
          )}
          {proposal !== undefined && (
            <button
              className="primary"
              disabled={
                !proposal.trim() ||
                proposal === segment.text ||
                loading ||
                editor.saving
              }
              onClick={() =>
                void editor
                  .apply(record, [{ row, body: proposal }])
                  .then((ok) => {
                    if (ok) close()
                    else
                      fail(
                        t(
                          "Could not save this change. Reopen the segment.",
                          "无法保存修改，请重新打开片段。",
                        ),
                      )
                  })
                  .catch((e) => fail(String(e)))
              }
            >
              {t("Apply", "应用")}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}
