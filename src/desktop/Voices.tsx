import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { Ellipsis, Fingerprint, Mic, Plus, Square } from "lucide-react"
import { toast } from "sonner"
import { AudioRange, pausePlayback } from "./Player"
import { Menu, Modal, Picker } from "./controls"
import { Progress } from "./Progress"
import { labels } from "./labels"
import { isSpeakerLabel } from "./transcriptTimeline"
import {
  type Settings,
  type Voice,
  type SampleSource,
  type RecordingData,
  call,
  client,
  clock,
  providerMessage,
  useText,
} from "./api"

function saved(prefs: Settings) {
  client.setQueryData(["settings"], prefs)
  void client.invalidateQueries({ queryKey: ["voice"] })
}
type Clip = { record: RecordingData; start: number; end: number; name?: string }
type FormOptions = {
  clip?: Clip
  replace?: Voice
  rename?: Voice
}
export function VoiceForm({
  prefs,
  close,
  clip,
  replace,
  rename,
}: FormOptions & { prefs: Settings; close: (saved?: boolean) => void }) {
  const t = useText()
  const people = prefs.voices ?? []
  const me = people.find((v) => v.personal)
  const display = (v: Voice) =>
    v.personal ? prefs.name.trim() || t("Me", "我") : v.name
  const existing =
    replace ?? rename ?? people.find((v) => display(v) === clip?.name)
  const [choice, select] = useState(existing?.id ?? "new")
  const person = people.find((v) => v.id === choice)
  const personal = choice === "me" || !!person?.personal
  const [name, setName] = useState(
    rename ? display(rename) : (clip?.name ?? ""),
  )
  const [consent, agree] = useState(false)
  const [start, left] = useState(clip?.start ?? 0)
  const [end, right] = useState(clip?.end ?? 0)
  const [recording, record] = useState(false)
  const [seconds, time] = useState(0)
  const [level, meter] = useState(0)
  const [busy, working] = useState(false)
  const [error, fail] = useState("")
  const stopping = useRef(false)
  const invalidRange =
    clip &&
    (!(end - start >= 4 && end - start <= 30) ||
      start < 0 ||
      end > clip.record.audio.duration)
  const reserved = (rename || choice === "new") && isSpeakerLabel(name)
  const disabled =
    !!reserved ||
    busy ||
    !!invalidRange ||
    (!personal && !person && !name.trim()) ||
    (!personal && !consent && !rename) ||
    (!!rename && !name.trim())
  function problem(e: unknown) {
    fail(providerMessage(String(e), t))
  }
  async function enroll(source: SampleSource) {
    saved(
      await call("enroll_voice", {
        enrollment: {
          source,
          personal,
          consent,
          name: person?.name ?? name,
          replace: person?.id,
        },
      }),
    )
    toast.success(t("Voiceprint saved", "声纹已保存"))
    close(true)
  }
  async function begin() {
    if (disabled) return
    working(true)
    fail("")
    try {
      if (rename) {
        saved(
          await call("update_voice", { id: rename.id, name, remove: false }),
        )
        close(true)
        return
      }
      if (
        person &&
        !(await confirm(
          t(
            "Replace the voiceprint for " + display(person) + "?",
            "替换 " + display(person) + " 的声纹？",
          ),
          { kind: "warning" },
        ))
      )
        return
      pausePlayback()
      if (clip)
        await enroll({
          kind: "recording",
          id: clip.record.id,
          audio: clip.record.audio.file,
          start,
          end,
        })
      else {
        await call("start_capture", { microphone: true, system: false })
        time(0)
        meter(0)
        record(true)
      }
    } catch (e) {
      problem(e)
    } finally {
      working(false)
    }
  }
  async function finish(keep: boolean) {
    if (stopping.current) return
    stopping.current = true
    working(true)
    record(false)
    try {
      const sample = await call("stop_capture")
      if (keep) await enroll({ kind: "microphone", file: sample.file })
      else {
        await call("discard_audio", { file: sample.file })
        close()
      }
    } catch (e) {
      problem(e)
    } finally {
      working(false)
      stopping.current = false
    }
  }
  const stop = useEffectEvent((keep: boolean) => void finish(keep))
  useEffect(() => {
    if (!recording) return
    let active = true
    const timer = setInterval(
      () =>
        void call("meter")
          .then(({ microphone, elapsed }) => {
            if (!active) return
            time(elapsed)
            meter(microphone?.peak ?? 0)
            if (elapsed >= 15) stop(true)
          })
          .catch(() => {
            if (active) stop(false)
          }),
      100,
    )
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [recording])
  function dismiss() {
    if (!busy) {
      if (recording) void finish(false)
      else close()
    }
  }
  return (
    <Modal
      wide={!!clip}
      close={dismiss}
      title={
        rename ? t("Rename speaker", "重命名说话人") : t(...labels.saveVoice)
      }
    >
      <div className="stack">
        {recording ? (
          <>
            <p>
              {t(
                "Speak naturally, one person at a time. The sample saves at 15 seconds.",
                "请单独自然说话，录满 15 秒后自动保存。",
              )}
            </p>
            <div className="row">
              <b>{clock(seconds)} / 00:15</b>
              <meter min="0" max="1" value={Math.sqrt(level)} />
            </div>
          </>
        ) : (
          <>
            {!rename && !replace && (
              <Picker
                showLabel
                label={t("Speaker", "说话人")}
                value={choice}
                onChange={(v) => {
                  select(v)
                  agree(false)
                }}
                options={[
                  ["new", t("New speaker", "新说话人")],
                  ...(!me ? [["me", t("My voice", "我的声音")] as const] : []),
                  ...people.map(
                    (v) =>
                      [
                        v.id,
                        display(v),
                        t("Replace voiceprint", "替换声纹"),
                      ] as const,
                  ),
                ]}
              />
            )}
            {(rename || choice === "new") && (
              <label>
                {t("Name", "姓名")}
                <input
                  value={name}
                  disabled={busy}
                  aria-invalid={!!reserved}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                />
                {reserved && (
                  <small className="danger">
                    {t(...labels.speakerNameRequired)}
                  </small>
                )}
              </label>
            )}
            {replace && <strong>{display(replace)}</strong>}
            {!rename && (
              <small>
                {t(
                  "Use 10–15 seconds of clear speech from one person. Voiceprints stay on this device.",
                  "建议选用 10 至 15 秒单人清晰语音。声纹仅保存在本机。",
                )}
              </small>
            )}
            {clip && (
              <>
                <AudioRange
                  r={clip.record}
                  start={start}
                  end={end}
                  left={left}
                  right={right}
                />
                <small className={invalidRange ? "danger" : ""}>
                  {invalidRange
                    ? t(
                        "Select 4–30 seconds of audio.",
                        "请选择 4 到 30 秒的音频。",
                      )
                    : t("Selection", "选区") +
                      " · " +
                      (end - start).toFixed(2) +
                      " s"}
                </small>
              </>
            )}
            {!personal && !rename && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                {t(
                  "This person agreed to save their voiceprint.",
                  "此人已同意保存其声纹。",
                )}
              </label>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
        {busy && <Progress label={t("Working…", "处理中…")} />}
        <footer>
          <button disabled={busy} onClick={dismiss}>
            {t("Cancel", "取消")}
          </button>
          {recording ? (
            <button
              className="primary"
              disabled={seconds < 6}
              onClick={() => void finish(true)}
            >
              <Square />
              {t("Use sample", "使用样本")}
            </button>
          ) : (
            <button
              className="primary"
              disabled={disabled}
              onClick={() => void begin()}
            >
              {rename ? (
                t("Save", "保存")
              ) : clip ? (
                t(...labels.saveVoice)
              ) : (
                <>
                  <Mic />
                  {t("Record a sample", "录制样本")}
                </>
              )}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}

export function Voices({
  prefs,
  lock,
  save,
  blocked,
}: {
  prefs: Settings
  lock: (v: boolean) => void
  save: (patch: Partial<Settings>) => Promise<void>
  blocked: boolean
}) {
  const t = useText()
  const status = useQuery({
    queryKey: ["voice"],
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: () => call("voice_status"),
  })
  const [form, show] = useState<FormOptions>()
  const [busy, set] = useState(false)
  const [error, fail] = useState("")
  function open(opts: FormOptions) {
    lock(true)
    show(opts)
  }
  async function work(task: () => Promise<void>) {
    lock(true)
    set(true)
    fail("")
    try {
      await task()
    } catch (e) {
      fail(providerMessage(String(e), t))
    } finally {
      set(false)
      lock(false)
    }
  }
  const people = prefs.voices ?? []
  const remove = async (v: Voice) => {
    if (
      !(await confirm(
        t(
          "Remove this voiceprint? Existing transcript names stay in place.",
          "删除此声纹？已有转写中的姓名会保留。",
        ),
        { kind: "warning" },
      ))
    )
      return
    saved(await call("update_voice", { id: v.id, remove: true }))
  }
  return (
    <div className="stack">
      <label className="check">
        <input
          type="checkbox"
          checked={prefs.diarization}
          disabled={busy}
          onChange={(e) =>
            void work(() => save({ diarization: e.target.checked }))
          }
        />
        {t("Separate speakers on this device", "在本机区分说话人")}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={prefs.match_voice}
          disabled={busy || !prefs.diarization || !people.length}
          onChange={(e) =>
            void work(() => save({ match_voice: e.target.checked }))
          }
        />
        {t("Recognize saved voices", "识别已保存的声音")}
      </label>
      <p>
        {t(
          "Finch labels confident matches during local speaker separation. Voiceprints stay in system credentials for this library. Microphone samples are deleted after processing.",
          "Finch 在本机区分说话人时标注高置信度的匹配。声纹存放在系统凭据中，仅供此录音库使用。录制的样本在处理后删除。",
        )}
      </p>
      <div className="stack voiceCard">
        <header>
          <h3>{t("Saved voices", "已保存的声音")}</h3>
          <button
            className="primary"
            disabled={busy || blocked}
            onClick={() => open({})}
          >
            <Plus />
            {t("Add voice", "添加声音")}
          </button>
        </header>
        {people.map((v) => {
          const name = v.personal ? prefs.name.trim() || t("Me", "我") : v.name
          return (
            <div key={v.id} className="voiceItem">
              <Fingerprint />
              <strong>{name}</strong>
              {v.personal && <small>{t("You", "你")}</small>}
              {status.data?.stale.includes(v.id) ? (
                <small>{t("Re-record required", "请重新录制")}</small>
              ) : (
                !v.enabled && <small>{t("Disabled", "已停用")}</small>
              )}
              <Menu
                icon={<Ellipsis />}
                label={t("Manage voice", "管理声音") + " · " + name}
              >
                <button disabled={busy} onClick={() => open({ rename: v })}>
                  {t("Rename", "重命名")}
                </button>
                <button
                  disabled={busy || blocked}
                  onClick={() => open({ replace: v })}
                >
                  {t("Replace voiceprint", "替换声纹")}
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void work(async () =>
                      saved(
                        await call("update_voice", {
                          id: v.id,
                          enabled: !v.enabled,
                          remove: false,
                        }),
                      ),
                    )
                  }
                >
                  {v.enabled ? t("Disable", "停用") : t("Enable", "启用")}
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => void work(() => remove(v))}
                >
                  {t("Remove", "移除")}
                </button>
              </Menu>
            </div>
          )
        })}
        <small>
          {t(
            "To use an existing recording, choose Save voiceprint from its transcript menu or audio editor.",
            "也可以在转写片段菜单或音频编辑器中选择“保存声纹”。",
          )}
        </small>
        {(error || status.error) && (
          <p className="danger">{error || String(status.error)}</p>
        )}
        {status.data && (
          <small>
            v{status.data.version} · {status.data.segmentation} +{" "}
            {status.data.embedding}
          </small>
        )}
      </div>
      {form && (
        <VoiceForm
          prefs={prefs}
          {...form}
          close={() => {
            show(undefined)
            lock(false)
          }}
        />
      )}
    </div>
  )
}
