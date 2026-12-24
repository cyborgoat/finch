import { resolveUnsaved, type ExitGuard } from "./unsaved"
import { useState, useImperativeHandle, type Ref } from "react"
import { useQuery } from "@tanstack/react-query"
import { confirm } from "@tauri-apps/plugin-dialog"
import { Copy, Feather, Pencil, Plus, Trash2 } from "lucide-react"
import {
  activeProfile,
  connectionWarning,
  call,
  client,
  type Settings,
  type Template,
  useText,
} from "./api"
import { HelpTip, Modal, Icon } from "./controls"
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
  ref,
  prefs,
  close,
  setup,
  unavailable,
  generate,
}: {
  ref?: Ref<ExitGuard>
  prefs: Settings
  close: () => void
  setup?: () => void
  unavailable?: string
  generate?: (kind: string) => Promise<void>
}) {
  const t = useText()
  const llm = activeProfile(prefs.llm)?.profile
  const options = {
    output: prefs.output,
    style: prefs.style,
    format: prefs.format,
  }
  const { data: builtins = [], error } = useQuery({
    queryKey: ["built-in-templates", options],
    queryFn: () => call("built_in_templates", options),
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
  const example = t(
    "Write a brief handoff for a teammate who missed the meeting. Start with a one-sentence summary, then list decisions and next steps. Include owners and due dates only when someone mentioned them.",
    "给没参会的同事写一份简短的交接笔记。先用一句话概括会议内容，再分点列出已做的决定和下一步计划。只写会上明确提到的负责人和截止日期。",
  )
  async function canLeave() {
    if (busy) return false
    if (!draft) return true
    const original = draft.id ? current : blank
    if (draft.body === original?.body && draft.name === original?.name)
      return true
    return resolveUnsaved(
      t,
      t("Save changes to this note template?", "保存对此笔记模板的更改吗？"),
      async () => (await save(draft)) === true,
    )
  }
  useImperativeHandle(ref, () => ({ canLeave }))
  async function leave(action: () => void) {
    if (!(await canLeave())) return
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
      return true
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
              <div className="templateInstructions">
                <div className="templateLabel">
                  <label htmlFor="templatePrompt">
                    {t("Instructions", "提示词")}
                  </label>
                  <HelpTip label={t("How to write a prompt", "如何编写提示词")}>
                    {t(
                      "Tell the model who will read the note, what to include and how to organize it. Finch already asks for a short title and Markdown. Save the template to reuse it on other recordings.",
                      "告诉模型这篇笔记写给谁、需要哪些内容，以及如何组织。Finch 会自动要求模型生成简短标题并使用 Markdown 格式。保存后就能在其他录音中复用。",
                    )}
                  </HelpTip>
                  {!draft.body.trim() && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => edit({ ...draft, body: example })}
                    >
                      {t("Use example prompt", "使用示例提示词")}
                    </button>
                  )}
                </div>
                <textarea
                  id="templatePrompt"
                  disabled={busy}
                  value={draft.body}
                  placeholder={t(
                    "e.g. List decisions and next steps by owner.",
                    "例如，按负责人列出决定和下一步行动。",
                  )}
                  onChange={(e) => edit({ ...draft, body: e.target.value })}
                />
              </div>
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
                <div className="templateLabel">
                  <h3>{name}</h3>
                  <HelpTip label={t("How templates work", "如何使用模板")}>
                    {t(
                      "A template is a reusable prompt. When you generate a note, Finch sends the prompt and transcript to your language model. Choose New template or duplicate this one, give it a name, write your instructions and save it under My templates.",
                      "模板是可以重复使用的提示词。生成笔记时，Finch 会把提示词和转写文本一起发送给你的语言模型。选择「新建模板」或复制当前模板，填写名称和提示词，保存后就能在「我的模板」中找到它。",
                    )}
                  </HelpTip>
                </div>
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
                  {llm ? (
                    <>
                      <small title={llm.url}>
                        {t("Generate with", "生成模型")} {llm.model}
                        <span className="danger">
                          {connectionWarning(llm, t)}
                        </span>
                      </small>
                      <footer>
                        <QuickProfile kind="llm" profiles={prefs.llm} />
                        <button
                          className="primary"
                          disabled={busy || !!unavailable}
                          onClick={() => void generate(current.id)}
                        >
                          <Feather />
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
                      {t("Set up language model", "配置语言模型")}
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
