import { labels } from "./labels"
import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  Fingerprint,
  Pencil,
  Play,
  RefreshCw,
  Settings2,
  StickyNote,
} from "lucide-react"
import { toast } from "sonner"
import {
  call,
  clock,
  providerMessage,
  refresh,
  report,
  useText,
  type RecordingData,
} from "./api"
import type { TurnPopup } from "./Turn"
import { isSpeakerLabel, type speakerGroups } from "./transcriptTimeline"

export function TurnMenu({
  popup,
  record,
  segments,
  names,
  disabled,
  editable,
  active,
  close,
  changed,
  edit,
  annotate,
  seek,
  settings,
  voice,
  retry,
  identify,
}: {
  popup: TurnPopup
  record: RecordingData
  segments: RecordingData["transcript"]["segments"]
  names: ReturnType<typeof speakerGroups>
  disabled: boolean
  editable: boolean
  active: number
  close: () => void
  changed: (old: string | null, name: string, all: boolean) => void
  edit: (row: number) => void
  annotate: (row: number) => void
  seek: (at: number) => void
  settings: () => void
  voice: (first: number, last: number) => void
  retry: (row: number) => void
  identify?: () => void
}) {
  const t = useText()
  const { anchor, first, last } = popup
  const { correction } = record.transcript
  const { id } = record
  const [mode, setMode] = useState(popup.mode)
  const [old, setOld] = useState(segments[first]?.speaker ?? null)
  const [value, setValue] = useState(() =>
    old && names.get(old)?.named ? old : "",
  )
  const [saving, setSaving] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const name = value.trim()
  const placeholder = isSpeakerLabel(name)
  const canSave = !disabled && !saving && !!name && name !== old && !placeholder
  const [row] = useState(active >= first && active <= last ? active : first)
  const target = segments[row]
  const group = old ? names.get(old) : undefined
  const title =
    mode === "manage"
      ? t("Speakers", "说话人")
      : mode === "actions"
        ? t("Turn actions", "发言操作")
        : group?.named
          ? t("Rename speaker", "重命名说话人")
          : t("Name speaker", "为说话人命名")
  const count = group?.count ?? last - first + 1
  const summary = t(
    count === 1 ? "1 segment" : count + " segments",
    count + " 个片段",
  )
  function dismiss() {
    close()
    anchor.focus({ preventScroll: true })
  }
  function startRename(label: string) {
    setOld(label)
    setValue(names.get(label)?.named ? label : "")
    setMode("rename")
  }
  useLayoutEffect(() => {
    const el = menu.current!
    function place() {
      const rect = anchor.getBoundingClientRect()
      const above = rect.top - 8,
        below = innerHeight - rect.bottom - 8
      const flip = below < 260 && above > below
      el.style.maxHeight = Math.max(100, flip ? above - 6 : below - 6) + "px"
      el.style.top =
        (flip ? rect.top - el.offsetHeight - 4 : rect.bottom + 4) + "px"
      el.style.left =
        Math.max(8, Math.min(rect.left, innerWidth - el.offsetWidth - 8)) + "px"
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    const input = el.querySelector("input")
    if (input) {
      input.focus()
      input.select()
    } else el.querySelector<HTMLButtonElement>("button:enabled")?.focus()
    window.addEventListener("resize", place)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", place)
    }
  }, [anchor, mode])
  useLayoutEffect(() => {
    function outside(e: Event) {
      if (
        e.target instanceof Node &&
        !menu.current?.contains(e.target) &&
        !anchor.contains(e.target)
      )
        close()
    }
    document.addEventListener("pointerdown", outside)
    document.addEventListener("focusin", outside)
    const panel = anchor.closest(".turns")
    panel?.addEventListener("scroll", outside)
    return () => {
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("focusin", outside)
      panel?.removeEventListener("scroll", outside)
    }
  }, [close, anchor])
  async function save() {
    if (!canSave) return
    setSaving(true)
    try {
      const revision = await call("speaker", {
        id,
        edit: {
          audio: record.audio.file,
          correction,
          old,
          name,
          first: group ? undefined : first,
          count,
          start: group?.start ?? segments[first].start,
          end: group?.end ?? segments[last].end,
        },
      })
      changed(old, name, !!group)
      refresh(id)
      close()
      toast.success(name + " · " + summary, {
        id: "speaker-assignment",
        duration: 10000,
        action: {
          label: t("Undo", "撤销"),
          onClick: () => {
            void call("undo_speaker", { id, revision })
              .then(() => refresh(id))
              .catch((e) => report(providerMessage(String(e), t)))
          },
        },
      })
    } catch (e) {
      report(providerMessage(String(e), t))
      setSaving(false)
    }
  }
  return createPortal(
    <div
      className="turnMenu popover"
      ref={menu}
      role="dialog"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === "Escape") {
          e.stopPropagation()
          dismiss()
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              "input,button:enabled",
            ),
          )
          const i = items.indexOf(document.activeElement as HTMLElement)
          items[
            (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
          ]?.focus()
        }
      }}
    >
      {mode === "manage" ? (
        <>
          {identify && (
            <button
              disabled={disabled || !editable}
              className="plain"
              onClick={() => {
                close()
                identify()
              }}
            >
              <Fingerprint />
              {t(...labels.identify)}
            </button>
          )}
          <strong>{t("Speakers in this recording", "此录音中的说话人")}</strong>
          {Array.from(names, ([n, info]) => (
            <button
              key={n}
              className="plain"
              disabled={disabled}
              data-color={info.color}
              onClick={() => startRename(n)}
            >
              <i />
              {n}
              <Pencil />
            </button>
          ))}
          <button
            className="plain menuRule"
            onClick={() => {
              close()
              settings()
            }}
          >
            <Settings2 />
            {t("Voice recognition settings", "语音识别设置")}
          </button>
        </>
      ) : mode === "actions" ? (
        <>
          <button
            className="plain"
            onClick={() => {
              close()
              seek(segments[first].start)
            }}
          >
            <Play />
            {t("Play continuously from here", "从这里连续播放")}
          </button>
          {!disabled && (
            <button
              className="plain"
              onClick={() => {
                close()
                voice(first, last)
              }}
            >
              <Fingerprint />
              {t(...labels.saveVoice)}
            </button>
          )}
          {first !== last && (
            <small>{t("Segment at ", "操作片段 ") + clock(target.start)}</small>
          )}
          {editable && !!target.text.trim() && target.end > target.start && (
            <button
              className="plain"
              onClick={() => {
                close()
                retry(row)
              }}
            >
              <RefreshCw />
              {t(...labels.retrySegment)}
            </button>
          )}
          {editable && !!target.text.trim() && (
            <button
              className="plain"
              onClick={() => {
                close()
                edit(row)
              }}
            >
              <Pencil />
              {t("Edit transcript", "编辑转写")}
            </button>
          )}
          {!disabled && (
            <button
              className="plain"
              onClick={() => {
                close()
                annotate(row)
              }}
            >
              <StickyNote />
              {record.side_notes.some((n) => n.row === row)
                ? t("Edit side note", "编辑旁注")
                : t("Add side note", "添加旁注")}
            </button>
          )}
        </>
      ) : (
        <>
          <strong>{title}</strong>
          <small>
            {old
              ? old + " · " + summary
              : clock(segments[first].start) +
                " – " +
                clock(segments[last].end)}
          </small>
          <input
            value={value}
            aria-label={t("Speaker name", "说话人姓名")}
            aria-invalid={placeholder}
            placeholder={t("Enter a name", "输入姓名")}
            disabled={saving}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                void save()
              }
            }}
          />
          {placeholder && (
            <small className="danger" role="alert">
              {t(...labels.speakerNameRequired)}
            </small>
          )}
          <button
            className="primary"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {t("Save", "保存")}
          </button>
        </>
      )}
    </div>,
    document.body,
  )
}
