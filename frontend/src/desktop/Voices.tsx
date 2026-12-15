import { Progress } from "./Progress"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { Mic, Square, Trash2, Fingerprint, ShieldCheck } from "lucide-react"
import { type Settings, call, client, useText, clock } from "./api"

export function Voices({
  prefs,
  lock,
}: {
  prefs: Settings
  lock: (value: boolean) => void
}) {
  const t = useText()
  const status = useQuery({
    queryKey: ["voice"],
    queryFn: () => call("voice_status"),
  })
  const profile = status.data
  const [busy, setBusy] = useState(false),
    [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0),
    [level, setLevel] = useState(0)
  const [enrolling, setEnrolling] = useState(false)
  const [error, fail] = useState("")
  const stopping = useRef(false)
  async function work(task: () => Promise<void>) {
    setBusy(true)
    lock(true)
    fail("")
    try {
      await task()
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
      lock(false)
    }
  }
  async function save(patch: Partial<Settings>) {
    await call("preferences", { prefs: { ...prefs, ...patch } })
    await client.invalidateQueries({ queryKey: ["settings"] })
  }
  async function begin() {
    document.querySelectorAll("audio").forEach((a) => a.pause())
    setBusy(true)
    lock(true)
    fail("")
    try {
      await call("start_capture", { system: false })
      setSeconds(0)
      setLevel(0)
      setRecording(true)
    } catch (e) {
      fail(String(e))
      lock(false)
    } finally {
      setBusy(false)
    }
  }
  async function finish(keep: boolean) {
    if (stopping.current) return
    stopping.current = true
    setRecording(false)
    setEnrolling(keep)
    await work(async () => {
      const clip = await call("stop_capture")
      if (!keep) {
        await call("discard_audio", { file: clip.file })
        return
      }
      await call("enroll_voice", { file: clip.file })
      await status.refetch()
      await save({ diarization: true, match_voice: true })
    })
    setEnrolling(false)
    stopping.current = false
  }
  const end = useEffectEvent((save: boolean) => void finish(save))
  useEffect(() => {
    if (!recording) return
    let active = true
    const timer = setInterval(
      () =>
        void call("meter")
          .then(([value, time]) => {
            if (!active) return
            setSeconds(time)
            setLevel(value)
            if (time >= 15) end(true)
          })
          .catch(() => {
            if (active) end(false)
          }),
      100,
    )
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [recording])
  async function remove() {
    if (
      !(await confirm(
        t(
          "Delete your voiceprint? Existing transcript names stay in place.",
          "删除个人声纹？现有转写文本中的姓名会保留。",
        ),
        { kind: "warning" },
      ))
    )
      return
    await work(async () => {
      await call("remove_voice")
      await status.refetch()
      await save({ match_voice: false })
    })
  }
  return (
    <div className="stack">
      <label className="check">
        <input
          type="checkbox"
          checked={prefs.diarization}
          disabled={busy || recording}
          onChange={(e) =>
            void work(() => save({ diarization: e.target.checked }))
          }
        />
        {t("Separate speakers on this device", "在本机区分说话人")}
      </label>
      <p>
        {t(
          "Finch groups speech into timed turns locally. Transcribing makes one API request per turn, which can increase usage.",
          "Finch 在本机将语音分成带有时间戳的片段。转写时每段会单独请求 API，可能增加用量。",
        )}
      </p>
      <div className="voiceCard stack">
        <header>
          <h2 className="row">
            <Fingerprint />
            {t("My voiceprint", "我的声纹")}
          </h2>
          {profile?.enrolled && (
            <small>
              {profile.stale
                ? t("Re-record required", "请重新录制")
                : t("Enrolled", "已录入")}
            </small>
          )}
        </header>
        <p>
          {t(
            "Read aloud for 10–15 seconds in a quiet room. Finch stores your voiceprint in system credentials to label you in future recordings. The sample is deleted after processing.",
            "在安静的环境中朗读 10–15 秒。Finch 将声纹存入系统凭据，用于在之后的录音中标注你。录制样本会在处理后删除。",
          )}
        </p>
        {recording ? (
          <>
            <p className="prompt">
              {t(
                "Today I’m recording a short sample of my voice. I want to remember the details of each conversation, from the first idea to the final decision.",
                "今天我在录制自己的声音。我希望记下每次对话中的细节，从最初的灵感到最后的决定，让重要的想法随时都能找到。",
              )}
            </p>
            <div className="row">
              <b>{clock(seconds)} / 00:15</b>
              <meter min="0" max="1" value={Math.sqrt(level)} />
            </div>
            <footer>
              <button onClick={() => void finish(false)}>
                {t("Cancel", "取消")}
              </button>
              <button
                className="primary"
                disabled={seconds < 6}
                onClick={() => void finish(true)}
              >
                <Square />
                {t("Use sample", "使用样本")}
              </button>
            </footer>
          </>
        ) : (
          <>
            {profile?.enrolled && !profile.stale && (
              <label className="check">
                <input
                  type="checkbox"
                  disabled={busy || !prefs.diarization}
                  checked={prefs.match_voice}
                  onChange={(e) =>
                    void work(() => save({ match_voice: e.target.checked }))
                  }
                />
                {t("Label matching turns as ", "将匹配的发言标记为 ")}
                {prefs.name.trim() || t("Me", "我")}
              </label>
            )}
            <div className="row">
              <button disabled={busy} onClick={() => void begin()}>
                <Mic />
                {busy
                  ? t("Working…", "处理中…")
                  : profile?.enrolled
                    ? t("Replace voiceprint", "重新录制")
                    : t("Record my voice", "录制我的声音")}
              </button>
              {profile?.enrolled && (
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  <Trash2 />
                  {t("Remove", "移除")}
                </button>
              )}
            </div>
          </>
        )}
        {enrolling && (
          <Progress label={t("Creating voiceprint", "正在创建声纹")} />
        )}
        <small>
          <ShieldCheck />
          {t(
            "Your voiceprint and sample never go to an API.",
            "声纹和录制样本不会发送到 API。",
          )}
        </small>
      </div>
      {(error || status.error) && (
        <p className="danger">{error || String(status.error)}</p>
      )}
      {profile && (
        <small>
          v{profile.version} · {profile.segmentation} + {profile.embedding}
        </small>
      )}
    </div>
  )
}
