import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { Copy, Pencil, Plus, Sparkles, Trash2 } from "lucide-react"
import { call, client, type Settings, type Template, useText } from "./api"
import { Modal, Icon } from "./controls"
import { QuickProfile } from "./Profiles"

const labels: Record<string, string> = {
  meeting_summary: "会议摘要",
  action_items: "待办事项",
  key_decisions: "关键决策",
  follow_up_email: "跟进邮件",
  project_update: "项目进展",
  interview: "访谈洞察",
  study_notes: "学习笔记",
  open_questions: "待解决问题",
}
const blank: Template = { id: "", name: "", body: "" }

export function Templates({
  prefs,
  close,
  setup,
  unavailable,
  generate,
}: {
  prefs: Settings
  close: () => void
  setup?: () => void
  unavailable?: string
  generate?: (kind: string) => Promise<void>
}) {
  const t = useText()
  const { data: builtins = [], error } = useQuery({
    queryKey: ["built-in-templates"],
    queryFn: () => call("built_in_templates"),
    staleTime: Infinity,
  })
  const [selected, select] = useState("meeting_summary")
  const [draft, edit] = useState<Template>()
  const [busy, lock] = useState(false)
  const [message, show] = useState("")
  const current = [...prefs.templates, ...builtins].find(
    (item) => item.id === selected,
  )
  const custom = prefs.templates.some((item) => item.id === selected)
  const title = (item: Template) => t(item.name, labels[item.id] ?? item.name)
  const name = current ? title(current) : ""
  async function leave(action: () => void) {
    if (busy) return
    if (
      draft &&
      (draft.body !== (draft.id ? current?.body : "") ||
        draft.name !== (draft.id ? current?.name : "")) &&
      !(await confirm(t("Discard template changes?", "放弃模板更改？"), {
        kind: "warning",
      }))
    )
      return
    edit(undefined)
    show("")
    action()
  }
  async function save(item?: Template) {
    if (busy) return
    if (
      !item &&
      !(await confirm(
        t(
          `Delete “${name}”? Existing notes will stay in your library.`,
          `删除“${name}”？已生成的笔记将保留。`,
        ),
        { kind: "warning" },
      ))
    )
      return
    lock(true)
    try {
      const next = item
        ? await call("save_template", { item })
        : await call("delete_template", { id: selected })
      client.setQueryData(["settings"], next)
      select(item ? item.id || next.templates[0].id : "meeting_summary")
      edit(undefined)
      show("")
    } catch (e) {
      show(String(e))
    } finally {
      lock(false)
    }
  }
  const list = (items: Template[]) =>
    items.map((item) => (
      <button
        key={item.id}
        className={!draft && item.id === selected ? "active" : "plain"}
        title={title(item)}
        onClick={() => void leave(() => select(item.id))}
      >
        {title(item)}
      </button>
    ))
  return (
    <Modal
      title={t("Note templates", "笔记模板")}
      wide
      close={() => void leave(close)}
    >
      <div className="templateLibrary">
        <nav>
          <button disabled={!!draft || busy} onClick={() => edit(blank)}>
            <Plus />
            {t("New template", "新建模板")}
          </button>
          {prefs.templates.length > 0 && (
            <>
              <h3>{t("My templates", "我的模板")}</h3>
              {list(prefs.templates)}
            </>
          )}
          <h3>{t("Built-in", "内置模板")}</h3>
          {list(builtins)}
        </nav>
        <div className="templateBody">
          {draft ? (
            <>
              <label>
                {t("Template name", "模板名称")}
                <input
                  autoFocus
                  disabled={busy}
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>
              <label className="templateInstructions">
                {t("Instructions", "提示词")}
                <textarea
                  disabled={busy}
                  value={draft.body}
                  placeholder={t(
                    "Describe the structure, details and tone of the note…",
                    "描述笔记结构、重点和语气…",
                  )}
                  onChange={(e) => edit({ ...draft, body: e.target.value })}
                />
              </label>
              <p>
                {t(
                  "Finch adds the transcript at the end. Use {{TRANSCRIPT}} once to place it elsewhere.",
                  "默认在末尾添加转写文本，也可以使用一次 {{TRANSCRIPT}} 指定位置。",
                )}
              </p>
              {message && (
                <p role="alert" className="danger">
                  {message}
                </p>
              )}
              <footer>
                <button disabled={busy} onClick={() => void leave(() => {})}>
                  {t("Cancel", "取消")}
                </button>
                <button
                  className="primary"
                  disabled={busy || !draft.name.trim() || !draft.body.trim()}
                  onClick={() => void save(draft)}
                >
                  {t("Save template", "保存模板")}
                </button>
              </footer>
            </>
          ) : current ? (
            <>
              <header>
                <h3>{name}</h3>
                <Icon
                  label={t("Duplicate template", "复制模板")}
                  onClick={() =>
                    edit({
                      ...current,
                      id: "",
                      name: t(`${name} copy`, `${name} 副本`),
                    })
                  }
                >
                  <Copy />
                </Icon>
                {custom && (
                  <>
                    <Icon
                      label={t("Edit template", "编辑模板")}
                      onClick={() => edit(current)}
                    >
                      <Pencil />
                    </Icon>
                    <Icon
                      label={t("Delete template", "删除模板")}
                      disabled={busy}
                      onClick={() => void save()}
                    >
                      <Trash2 />
                    </Icon>
                  </>
                )}
              </header>
              <pre>{current.body}</pre>
              {message && (
                <p role="alert" className="danger">
                  {message}
                </p>
              )}
              {generate && (
                <>
                  {unavailable && <p>{unavailable}</p>}
                  {prefs.llm.length ? (
                    <>
                      <small title={prefs.llm[0].url}>
                        {t("Generate with", "生成模型")} {prefs.llm[0].model}
                      </small>
                      <footer>
                        <QuickProfile kind="llm" profiles={prefs.llm} />
                        <button
                          className="primary"
                          disabled={busy || !!unavailable}
                          onClick={() => void generate(current.id)}
                        >
                          <Sparkles />
                          {t("Generate note", "生成笔记")}
                        </button>
                      </footer>
                    </>
                  ) : (
                    <button
                      onClick={() => {
                        close()
                        setup?.()
                      }}
                    >
                      {t("Set up AI model", "配置 AI 模型")}
                    </button>
                  )}
                </>
              )}
            </>
          ) : (
            <p>
              {error ? String(error) : t("Loading templates…", "正在加载模板…")}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
