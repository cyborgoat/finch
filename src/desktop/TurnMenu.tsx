import { useMemo, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Pencil, Play, Plus, Settings2, StickyNote } from "lucide-react"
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
import { detectedSpeaker } from "./transcriptTimeline"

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
}: {
  popup: TurnPopup
  record: RecordingData
  segments: RecordingData["transcript"]["segments"]
  names: Map<string, { color: number }>
  disabled: boolean
  editable: boolean
  active: number
  close: () => void
  changed: (old: string | null, name: string, all: boolean) => void
  edit: (row: number) => void
  annotate: (row: number) => void
  seek: (at: number) => void
  settings: () => void
}) {
  const t = useText()
  const { anchor, first, last } = popup
  const { correction } = record.transcript
  const { id } = record
  const [mode, setMode] = useState(popup.mode)
  const [old, setOld] = useState(segments[first]?.speaker ?? null)
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const rename = mode === "rename"
  const name = value.trim()
  const [row] = useState(active >= first && active <= last ? active : first)
  const target = segments[row]
  const [local, setLocal] = useState(false)
  const detected = useMemo(
    () =>
      mode === "assign" ? detectedSpeaker(segments, first, last) : undefined,
    [segments, first, last, mode],
  )
  const group = local ? undefined : detected
  const chooseScope = detected && detected.count > last - first + 1
  const matches = useMemo(
    () => (rename ? segments.filter((s) => s.speaker === old) : []),
    [segments, rename, old],
  )
  const options = [...names.keys()].filter((n) =>
    n.toLocaleLowerCase().includes(name.toLocaleLowerCase()),
  )
  const title =
    mode === "manage"
      ? t("Speakers", "说话人")
      : rename
        ? t("Rename throughout recording", "重命名整段录音中的说话人")
        : mode === "actions"
          ? t("Turn actions", "发言操作")
          : t("Assign speaker", "指定说话人")
  const count = rename ? matches.length : (group?.count ?? last - first + 1)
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
    setValue(label)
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
  async function save(next: string) {
    if (disabled || saving || !next || next === old) return
    setSaving(true)
    try {
      const revision = await call("speaker", {
        id,
        edit: {
          audio: record.audio.file,
          correction,
          old,
          name: next,
          first: rename || group ? undefined : first,
          source: group?.source,
          count,
          start: group?.start ?? (rename ? matches[0] : segments[first]).start,
          end: group?.end ?? (rename ? matches[count - 1] : segments[last]).end,
        },
      })
      changed(old, next, rename || !!group?.wholeName)
      refresh(id)
      close()
      toast.success(
        rename
          ? t("Speaker renamed", "已重命名说话人")
          : next + " · " + summary,
        {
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
        },
      )
    } catch (e) {
      report(providerMessage(String(e), t))
      setSaving(false)
    }
  }
  const create = !!name && !names.has(name)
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
          <strong>{t("Rename in this recording", "在此录音中重命名")}</strong>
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
          {first !== last && (
            <small>{t("Segment at ", "操作片段 ") + clock(target.start)}</small>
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
          {chooseScope ? (
            <div
              className="assignmentScope"
              role="group"
              aria-label={t("Apply to", "应用范围")}
            >
              <button
                className="plain"
                aria-pressed={!local}
                disabled={saving}
                onClick={() => setLocal(false)}
              >
                {t(
                  "All " + detected.count + " segments",
                  "全部 " + detected.count + " 个片段",
                )}
              </button>
              <button
                className="plain"
                aria-pressed={local}
                disabled={saving}
                onClick={() => setLocal(true)}
              >
                {first === last
                  ? t("This segment", "仅此片段")
                  : t("This turn", "仅本次发言")}
              </button>
            </div>
          ) : (
            <small>
              {rename || group
                ? old + " · " + summary
                : clock(segments[first].start) +
                  " – " +
                  clock(segments[last].end) +
                  (count > 1 ? " · " + summary : "")}
            </small>
          )}
          <input
            value={value}
            aria-label={t("Speaker name", "说话人姓名")}
            placeholder={t("Search or enter a name", "搜索或输入姓名")}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                if (name) void save(name)
              }
            }}
          />
          {rename ? (
            <button
              className="primary"
              disabled={!name || name === old || disabled || saving}
              onClick={() => void save(name)}
            >
              {names.has(name) && name !== old
                ? t("Merge into ", "合并到 ") + name
                : t("Rename speaker", "重命名说话人")}
            </button>
          ) : (
            <>
              {options.map((n) => (
                <button
                  className="plain"
                  key={n}
                  disabled={saving || disabled}
                  data-color={names.get(n)?.color}
                  onClick={() => (n === old ? dismiss() : void save(n))}
                >
                  <i />
                  {n}
                  {n === old && <Check />}
                </button>
              ))}
              {create && (
                <button
                  className="plain"
                  disabled={saving || disabled}
                  onClick={() => void save(name)}
                >
                  <Plus />
                  {t("Add ", "添加 ")}“{name}”
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>,
    document.body,
  )
}
