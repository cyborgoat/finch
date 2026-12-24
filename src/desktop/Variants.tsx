import { labels } from "./labels"
import { useState, useEffect, useRef } from "react"
import { useQuery } from "@tanstack/react-query"
import { call, useText, type RecordingData } from "./api"
import { Modal } from "./controls"
import { CorrectionReview } from "./CorrectionReview"
import type { TranscriptEditor } from "./TranscriptEditor"
import type { Review } from "./chatSession"
import "./chat.css"

export function Variants({
  record,
  editor,
  seek,
  reveal,
}: {
  record: RecordingData
  editor: TranscriptEditor
  seek: (at: number) => void
  reveal: (row: number) => void
}) {
  const t = useText()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const [origin] = useState(record)
  const { before, preferred: initial } = editor.variants!
  const [value, setValue] = useState(initial)
  const [preferred, setPreferred] = useState(initial)
  const [spelling, setSpelling] = useState(true)
  const [sound, setSound] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [decisions, setDecisions] = useState<Review["decisions"]>({})
  const close = () => {
    if (!editor.saving) editor.setVariants(undefined)
  }
  const query = { preferred, before, spelling, sound, expanded }
  const stale =
    origin.audio.file !== record.audio.file ||
    origin.transcript.correction !== record.transcript.correction ||
    origin.transcript.text !== record.transcript.text
  const ready = preferred === value.trim() && /[\p{L}\p{N}]/u.test(preferred)
  const results = useQuery({
    queryKey: ["variants", record.id, origin.transcript.correction, query],
    queryFn: () => call("find_transcript_variants", { id: record.id, query }),
    enabled: ready && !stale && !decisions.batch,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  useEffect(() => {
    const timer = setTimeout(() => setPreferred(value.trim()), 240)
    return () => clearTimeout(timer)
  }, [value])
  const locked = !!decisions.batch || editor.saving || stale
  return (
    <Modal title={labels.findVariants} close={close} wide>
      <div className="variantSearch">
        <label>
          {t("Preferred spelling", "正确拼写")}
          <input
            ref={input}
            placeholder={t("e.g. MAAP", "例如，MAAP")}
            maxLength={100}
            disabled={locked}
            value={value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setValue(e.target.value)
              setDecisions({})
            }}
          />
        </label>
        <small>
          {t(
            "Searching this recording locally for variants of",
            "在此录音中本地查找以下原文的变体",
          )}{" "}
          “{before}”
        </small>
        <div className="variantOptions">
          <label>
            <input
              type="checkbox"
              disabled={locked}
              checked={spelling}
              onChange={() => setSpelling(!spelling)}
            />
            {t("Similar spelling", "相似拼写")}
          </label>
          <label>
            <input
              type="checkbox"
              disabled={locked}
              checked={sound}
              onChange={() => setSound(!sound)}
            />
            {t("Similar sound", "相似读音")}
          </label>
          <label>
            <input
              type="checkbox"
              disabled={locked || (!sound && !spelling)}
              checked={expanded}
              onChange={() => setExpanded(!expanded)}
            />
            {t("Include weaker matches", "包含较弱匹配")}
          </label>
        </div>
        {stale && !decisions.batch ? (
          <small>
            {t(
              "Transcript changed. Reopen Find variants.",
              "转写已更改，请重新打开 Find variants。",
            )}
          </small>
        ) : !value.trim() ? (
          <small>{t("Enter a spelling.", "请输入正确拼写。")}</small>
        ) : preferred !== value.trim() || results.isFetching ? (
          <small>{t("Finding matches…", "正在查找…")}</small>
        ) : !ready || results.error ? (
          <small>
            {t(
              "Unable to search. Check the term and try again.",
              "无法查找，请检查输入后重试。",
            )}
          </small>
        ) : !results.data?.length ? (
          <small>
            {t(
              "No other spellings found. Edit the preferred spelling or include weaker matches.",
              "未找到其他拼写。请修改正确拼写或包含较弱匹配。",
            )}
          </small>
        ) : (
          <CorrectionReview
            edits={results.data}
            review={{
              origin: { record: origin, scope: "transcript" },
              decisions,
            }}
            stale={stale}
            assistant={{
              correcting: editor.saving,
              applyCorrections: editor.apply,
              reveal,
            }}
            seek={seek}
            decide={(keys, status) => {
              if (keys === "batch" && status === "rejected") return close()
              setDecisions((previous) => ({
                ...previous,
                ...Object.fromEntries(
                  [keys].flat().map((key) => [key, status]),
                ),
              }))
            }}
          />
        )}
        {decisions.batch && (
          <footer>
            {editor.variants?.undo && (
              <button onClick={editor.variants.undo}>
                {t("Undo", "撤销")}
              </button>
            )}
            <button className="primary" onClick={close}>
              {t("Done", "完成")}
            </button>
          </footer>
        )}
      </div>
    </Modal>
  )
}
