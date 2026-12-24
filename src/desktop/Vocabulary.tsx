import { useState, useImperativeHandle, type Ref } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { BookmarkPlus, Check, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { Icon } from "./controls"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import {
  call,
  client,
  report,
  useText,
  type Spelling,
  type VocabularyChange,
} from "./api"

async function update(change: VocabularyChange) {
  const settings = await call("update_vocabulary", { change })
  client.setQueryData(["settings"], settings)
}

function errorText(error: unknown, t: ReturnType<typeof useText>) {
  const text = String(error)
  if (text === "This spelling is already in your vocabulary.")
    return t(text, "词汇表已包含该拼写。")
  if (text === "Vocabulary changed. Reopen the entry and try again.")
    return t(text, "词汇表已更改，请重新打开该词条后重试。")
  if (text === "Use a single line of up to 100 characters for each spelling.")
    return t(text, "每个拼写限一行，最多 100 个字符。")
  return text
}

export function RememberSpelling({
  before,
  after,
}: {
  before: string
  after: string
}) {
  const t = useText()
  const [busy, setBusy] = useState(false)
  const { data: saved } = useQuery({
    queryKey: ["settings"],
    queryFn: () => call("settings"),
    staleTime: Infinity,
    select: (prefs) =>
      prefs.vocabulary?.some(
        (entry) =>
          entry.term === after &&
          [entry.term, ...entry.variants].some(
            (v) => v.toLowerCase() === before.toLowerCase(),
          ),
      ),
  })
  if (saved)
    return (
      <small className="remembered success">
        <Check />
        {t("In vocabulary", "已加入词汇表")}
      </small>
    )
  async function remember() {
    setBusy(true)
    try {
      await update({ action: "remember", before, after })
    } catch (error) {
      report(errorText(error, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      className="link rememberSpelling"
      disabled={busy}
      onClick={() => void remember()}
      title={
        t(
          "Save for future transcript reviews in this library",
          "保存以供此录音库后续检查转写时使用",
        ) +
        " · " +
        before +
        " → " +
        after
      }
    >
      <BookmarkPlus />
      {t("Remember this spelling", "记住此拼写")}
    </button>
  )
}

type Draft = { previous?: Spelling; term: string; variants: string }

export function Vocabulary({
  ref,
  entries,
}: {
  ref: Ref<ExitGuard>
  entries: Spelling[]
}) {
  const t = useText()
  const [draft, edit] = useState<Draft>()
  const [query, search] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, showError] = useState("")
  const termLabel = t("Preferred spelling", "正确拼写")
  const variantsLabel = t("Other spellings in transcripts", "转写中出现的写法")
  const addLabel = t("Add term", "添加词条")
  const searchLabel = t("Search vocabulary", "搜索词汇表")
  const filtered = entries.filter((entry) =>
    [entry.term, ...entry.variants].some((value) =>
      value.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  )
  function start(previous?: Spelling) {
    showError("")
    edit({
      previous,
      term: previous?.term ?? "",
      variants: previous?.variants.join("\n") ?? "",
    })
  }
  async function submit(change: VocabularyChange) {
    if (busy) return false
    setBusy(true)
    showError("")
    try {
      await update(change)
      if (change.action === "save") search("")
      edit(undefined)
      return true
    } catch (error) {
      showError(errorText(error, t))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (!draft) return true
    return submit({
      action: "save",
      previous: draft.previous,
      item: {
        term: draft.term.trim(),
        variants: draft.variants
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean),
      },
    })
  }
  useImperativeHandle(ref, () => ({
    async canLeave() {
      if (busy) return false
      if (
        !draft ||
        (draft.term === (draft.previous?.term ?? "") &&
          draft.variants === (draft.previous?.variants.join("\n") ?? ""))
      )
        return true
      return resolveUnsaved(
        t,
        t("Save changes to this term?", "保存对此词条的更改吗？"),
        save,
      )
    },
  }))
  async function remove(previous: Spelling) {
    if (
      await confirm(
        t(
          "Remove “" + previous.term + "” from this library’s vocabulary?",
          "从此录音库的词汇表移除“" + previous.term + "”吗？",
        ),
        { kind: "warning" },
      )
    )
      await submit({ action: "delete", previous })
  }
  return (
    <div className="vocabulary stack">
      <p>
        {t(
          "Save names and terms for this library. Finch uses these spellings locally and may send matching terms to your model during AI review. You choose which corrections to apply.",
          "为此录音库保存人名和术语。Finch 在本地匹配拼写，AI 检查时可能将匹配的词条发送给语言模型。由你决定应用哪些更正。",
        )}
      </p>
      {error && (
        <span role="alert" className="danger">
          {error}
        </span>
      )}
      {draft ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label>
            {termLabel}
            <input
              autoFocus
              value={draft.term}
              readOnly={busy}
              placeholder={t("e.g. MAAP", "例如，MAAP")}
              onChange={(e) => edit({ ...draft, term: e.target.value })}
            />
          </label>
          <label>
            {variantsLabel} · {t("Optional, one per line", "可选，每行一个")}
            <textarea
              rows={4}
              readOnly={busy}
              value={draft.variants}
              placeholder={"map\nM A A P"}
              onChange={(e) => edit({ ...draft, variants: e.target.value })}
            />
          </label>
          <footer>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                edit(undefined)
                showError("")
              }}
            >
              {t("Cancel", "取消")}
            </button>
            <button className="primary" disabled={busy || !draft.term.trim()}>
              {t("Save", "保存")}
            </button>
          </footer>
        </form>
      ) : (
        <>
          <div className="row">
            {entries.length > 0 && (
              <div className="search">
                <Search />
                <input
                  type="search"
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
            )}
            <button className="primary" disabled={busy} onClick={() => start()}>
              <Plus />
              {addLabel}
            </button>
          </div>
          {filtered.length ? (
            <div className="vocabularyList">
              <div>
                <span>{termLabel}</span>
                <span>{variantsLabel}</span>
              </div>
              {filtered.map((entry) => (
                <div key={entry.term}>
                  <strong>{entry.term}</strong>
                  <span>{entry.variants.join(t(", ", "、")) || "—"}</span>
                  <Icon
                    label={t("Edit ", "编辑") + entry.term}
                    disabled={busy}
                    onClick={() => start(entry)}
                  >
                    <Pencil />
                  </Icon>
                  <Icon
                    label={t("Remove ", "移除") + entry.term}
                    disabled={busy}
                    onClick={() => void remove(entry)}
                  >
                    <Trash2 />
                  </Icon>
                </div>
              ))}
            </div>
          ) : (
            <p className="vocabularyEmpty">
              {entries.length
                ? t("No matching terms", "没有匹配的词条")
                : t(
                    "Add your first term here or choose “Remember this spelling” after accepting a correction in Chat.",
                    "在这里添加第一个词条，或在对话中接受更正后选择“记住此拼写”。",
                  )}
            </p>
          )}
        </>
      )}
    </div>
  )
}
