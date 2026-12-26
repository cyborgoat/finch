import { useState, useImperativeHandle, type Ref } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import {
  BookmarkPlus,
  Check,
  FileUp,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { Icon } from "./controls"
import { VocabularyGuide } from "./VocabularyGuide"
import { resolveUnsaved, type ExitGuard } from "./unsaved"
import {
  call,
  client,
  report,
  useText,
  type Spelling,
  type VocabularyChange,
  type VocabularyPreview,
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
  if (text === "The current library is unavailable.")
    return t(text, "当前录音库不可用。")
  if (text === "Choose a vocabulary file up to 5 MiB.")
    return t(text, "请选择不超过 5 MiB 的词汇表文件。")
  if (text === "Import up to 10,000 rows at a time.")
    return t(text, "每次最多导入 10,000 行。")
  if (text === "Save the vocabulary file as UTF-8 and try again.")
    return t(text, "请将词汇表文件保存为 UTF-8 编码后重试。")
  if (text === "Could not read this vocabulary file.")
    return t(text, "无法读取此词汇表文件。")
  if (text === "Choose a TXT, CSV or TSV file.")
    return t(text, "请选择 TXT、CSV 或 TSV 文件。")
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

function ImportPreview({ preview }: { preview: VocabularyPreview }) {
  const t = useText()
  const [page, setPage] = useState(0)
  const { items, updated, unchanged, errors } = preview
  const reasons = {
    missing: t("Missing preferred spelling", "缺少正确拼写"),
    term: t(
      "Preferred spelling must be one line, up to 100 characters",
      "正确拼写限一行，最多 100 个字符",
    ),
    variant: t(
      "Each variant must be one line, up to 100 characters",
      "每个变体限一行，最多 100 个字符",
    ),
    quotes: t("Check quotation marks and line breaks", "请检查引号和换行符"),
  }
  return (
    <>
      <div className="vocabularySummary">
        <strong>
          <FileUp aria-hidden />
          {t("Import preview", "导入预览")} · {preview.filename}
        </strong>
        <dl aria-live="polite">
          {[
            [t("New terms", "新增词条"), items.length - updated],
            [t("Updated terms", "更新词条"), updated],
            [t("Duplicates", "重复行"), unchanged],
            [t("Invalid rows", "无效行"), errors.length],
          ].map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      </div>
      {items.length > 0 ? (
        <>
          <div className="vocabularyList vocabularySample">
            <div>
              <span>{t("Preferred spelling", "正确拼写")}</span>
              <span>{t("Variants to add", "待添加的变体")}</span>
            </div>
            {items.slice(0, 5).map(({ term, variants }) => (
              <div key={term}>
                <strong>{term}</strong>
                <span>
                  {variants.slice(0, 5).join(t(", ", "、")) || "—"}
                  {variants.length > 5 && "…"}
                </span>
              </div>
            ))}
          </div>
          <p>
            {items.length > 5 &&
              t("Showing the first 5 changes. ", "仅显示前 5 项更改。")}
            {t(
              "Existing spellings are kept. New variants will be merged.",
              "保留已有拼写，合并新变体。",
            )}
          </p>
        </>
      ) : (
        <p>
          {unchanged || errors.length
            ? t("No changes to import.", "没有可导入的更改。")
            : t("No terms found in this file.", "文件中没有词条。")}
        </p>
      )}
      {errors.length > 0 && (
        <div className="vocabularyErrors">
          <strong>{t("These rows will be skipped", "将跳过以下行")}</strong>
          <ul>
            {errors.slice(page * 5, page * 5 + 5).map(({ line, reason }) => (
              <li key={line}>
                {t("Line " + line, "第 " + line + " 行")} · {reasons[reason]}
              </li>
            ))}
          </ul>
          {errors.length > 5 && (
            <footer>
              <button
                className="link"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                {t("Previous", "上一页")}
              </button>
              <span>
                {page + 1} / {Math.ceil(errors.length / 5)}
              </span>
              <button
                className="link"
                disabled={(page + 1) * 5 >= errors.length}
                onClick={() => setPage(page + 1)}
              >
                {t("Next", "下一页")}
              </button>
            </footer>
          )}
        </div>
      )}
    </>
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
  const [limit, setLimit] = useState(50)
  const [preview, setPreview] = useState<VocabularyPreview>()
  const [imported, setImported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, showError] = useState("")
  const termLabel = t("Preferred spelling", "正确拼写")
  const variantsLabel = t("Other spellings in transcripts", "转写中出现的写法")
  const addLabel = t("Add term", "添加词条")
  const searchLabel = t("Search vocabulary", "搜索词汇表")
  const needle = query.trim().toLowerCase()
  const filtered = !needle
    ? entries
    : entries.filter((entry) =>
        [entry.term, ...entry.variants].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
  async function pickFile() {
    if (busy) return
    setBusy(true)
    setImported(false)
    showError("")
    try {
      const result = await call("preview_vocabulary_import")
      if (result) setPreview(result)
    } catch (error) {
      setPreview(undefined)
      showError(errorText(error, t))
    } finally {
      setBusy(false)
    }
  }
  function start(previous?: Spelling) {
    setImported(false)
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
    setImported(false)
    showError("")
    try {
      await update(change)
      if (change.action === "save" || change.action === "import") {
        search("")
        setLimit(50)
      }
      if (change.action === "import") {
        setPreview(undefined)
        setImported(true)
      }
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
      {!preview && (
        <p>
          {t(
            "Save names and terms for this library. Finch uses these spellings locally and may send matching terms to your model during AI review. You choose which corrections to apply.",
            "为此录音库保存人名和术语。Finch 在本地匹配拼写，AI 检查时可能将匹配的词条发送给语言模型。由你决定应用哪些更正。",
          )}
        </p>
      )}
      {error && (
        <span role="alert" className="danger">
          {error}
        </span>
      )}
      {imported && (
        <span role="status" className="success">
          {t("Vocabulary imported.", "词汇表导入成功。")}
        </span>
      )}
      {preview ? (
        <>
          <ImportPreview
            key={preview.filename + ":" + preview.errors.length}
            preview={preview}
          />
          <VocabularyGuide />
          <footer className="vocabularyActions">
            <button
              className="link"
              disabled={busy}
              onClick={() => void pickFile()}
            >
              {t("Choose another file", "选择其他文件")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setPreview(undefined)
                showError("")
              }}
            >
              {t("Cancel", "取消")}
            </button>
            <button
              className="primary"
              disabled={busy || !preview.items.length}
              onClick={() =>
                void submit({ action: "import", items: preview.items })
              }
            >
              {preview.errors.length
                ? t("Import valid rows", "导入有效行")
                : t("Import", "导入")}
            </button>
          </footer>
        </>
      ) : draft ? (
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
                  onChange={(e) => {
                    search(e.target.value)
                    setLimit(50)
                    setImported(false)
                  }}
                />
              </div>
            )}
            <button disabled={busy} onClick={() => void pickFile()}>
              <FileUp />
              {t("Import from file", "从文件导入")}
            </button>
            <button className="primary" disabled={busy} onClick={() => start()}>
              <Plus />
              {addLabel}
            </button>
          </div>
          <VocabularyGuide />
          {filtered.length ? (
            <div className="vocabularyList">
              <div>
                <span>{termLabel}</span>
                <span>{variantsLabel}</span>
              </div>
              {filtered.slice(0, limit).map((entry) => (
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
          {filtered.length > limit && (
            <button className="link" onClick={() => setLimit(limit + 50)}>
              {t("Show more", "显示更多")} · {limit} / {filtered.length}
            </button>
          )}
        </>
      )}
    </div>
  )
}
