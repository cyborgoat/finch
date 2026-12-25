import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  Check,
  Ellipsis,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { report, useText } from "./api"
import { Icon, Menu, Rename } from "./controls"
import { newTab, unsaved } from "./chatTabs"
import type { useChats } from "./chatSession"

type Chats = ReturnType<typeof useChats>

export function ChatWorkspace({
  chat,
  children,
  focusInput,
}: {
  chat: Chats
  children: ReactNode
  focusInput: () => void
}) {
  const t = useText()
  const [drop, showDrop] = useState<{ from: number; to: number }>()
  const [history, showHistory] = useState(false)
  const [filter, search] = useState("")
  const [rename, renaming] = useState<string>()
  const strip = useRef<HTMLDivElement>(null)
  const historyButton = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ x: number; moved: boolean } | null>(null)
  const { tabs, thread, threads, live } = chat
  const fallback = t("New chat", "新对话")
  const titles = useMemo(
    () => new Map(threads.map(({ id, title }) => [id, title])),
    [threads],
  )
  function title(id: string) {
    return titles.get(id) || (live?.thread === id && live.question) || fallback
  }
  function focusTab() {
    strip.current
      ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      ?.focus()
  }
  useLayoutEffect(() => {
    const bar = strip.current!
    const reveal = () =>
      bar
        .querySelector('[aria-selected="true"]')
        ?.parentElement?.scrollIntoView({
          block: "nearest",
          inline: "nearest",
        })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [thread, tabs, threads])
  function dismiss() {
    showHistory(false)
    search("")
    historyButton.current?.focus()
  }
  function choose(id: string, composer = true) {
    chat.select(id)
    if (
      history &&
      strip.current &&
      strip.current.closest(".chatDock")!.clientWidth < 820
    )
      dismiss()
    if (composer) requestAnimationFrame(focusInput)
  }
  function actions(id: string) {
    return (
      <Menu
        label={t("Chat options", "对话选项") + " · " + title(id)}
        icon={<Ellipsis />}
      >
        <button onClick={() => renaming(id)}>
          <Pencil />
          {t("Rename", "重命名")}
        </button>
        <button
          disabled={live?.thread === id || chat.starting === id}
          className="danger"
          onClick={() => void chat.remove(id).catch(report)}
        >
          <Trash2 />
          {t("Delete chat", "删除对话")}
        </button>
      </Menu>
    )
  }
  const query = filter.trim().toLowerCase()
  const matches = query
    ? threads.filter((c) => title(c.id).toLowerCase().includes(query))
    : threads
  return (
    <div className="chatWorkspace">
      <div className="chatBar">
        <div
          ref={strip}
          className="chatTabs"
          role="tablist"
          aria-label={t("Open conversations", "已打开的对话")}
        >
          {tabs.map((id, index) => {
            const active = thread === id
            const name = title(id)
            return (
              <div
                key={id}
                className="chatTab"
                role="presentation"
                data-current={active}
                data-drop={
                  index === drop?.to
                    ? drop.from < index
                      ? "after"
                      : "before"
                    : undefined
                }
              >
                <button
                  type="button"
                  role="tab"
                  id={"thread-" + id}
                  aria-selected={active}
                  aria-controls={active ? "chat-panel" : undefined}
                  tabIndex={active ? 0 : -1}
                  title={name}
                  aria-label={name}
                  aria-description={
                    (live?.thread === id && !live.settled) ||
                    chat.starting === id
                      ? t("Answering", "正在回答")
                      : chat.hasDraft(id)
                        ? t("Draft", "草稿")
                        : undefined
                  }
                  disabled={chat.initializing}
                  onClick={(e) => {
                    if (!e.detail || !drag.current?.moved) choose(id, false)
                  }}
                  onDoubleClick={() => {
                    if (!unsaved(id)) renaming(id)
                  }}
                  onKeyDown={(e) => {
                    const offset =
                      e.key === "ArrowRight"
                        ? 1
                        : e.key === "ArrowLeft"
                          ? -1
                          : 0
                    if (e.key === "Delete") {
                      e.preventDefault()
                      if (chat.starting !== id)
                        void chat.close(id).then(focusTab).catch(report)
                      return
                    }
                    if (!offset && e.key !== "Home" && e.key !== "End") return
                    e.preventDefault()
                    if (e.altKey && offset) chat.move(index, index + offset)
                    else
                      chat.select(
                        tabs[
                          e.key === "Home"
                            ? 0
                            : e.key === "End"
                              ? tabs.length - 1
                              : (index + offset + tabs.length) % tabs.length
                        ],
                      )
                    requestAnimationFrame(focusTab)
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    drag.current = { x: e.clientX, moved: false }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    const start = drag.current
                    if (
                      !start ||
                      !e.currentTarget.hasPointerCapture(e.pointerId) ||
                      Math.abs(e.clientX - start.x) < 5
                    )
                      return
                    start.moved = true
                    const bar = strip.current!
                    const bounds = bar.getBoundingClientRect()
                    if (e.clientX < bounds.left + 16) bar.scrollLeft -= 16
                    if (e.clientX > bounds.right - 16) bar.scrollLeft += 16
                    const next = Array.from(bar.children).findIndex((el) => {
                      const box = el.getBoundingClientRect()
                      return e.clientX >= box.left && e.clientX <= box.right
                    })
                    const to =
                      next >= 0
                        ? next
                        : e.clientX < bounds.left
                          ? 0
                          : tabs.length - 1
                    if (to === index) showDrop(undefined)
                    else if (drop?.to !== to) showDrop({ from: index, to })
                  }}
                  onPointerCancel={() => {
                    showDrop(undefined)
                    drag.current = null
                  }}
                  onPointerUp={() => {
                    // Moving the captured element before release loses pointer capture.
                    if (drop) chat.move(drop.from, drop.to)
                    showDrop(undefined)
                  }}
                >
                  {((live?.thread === id && !live.settled) ||
                    chat.starting === id) && (
                    <LoaderCircle
                      className="spin"
                      aria-label={t("Answering", "正在回答")}
                    />
                  )}
                  <span>{name}</span>
                  {chat.hasDraft(id) && <i aria-label={t("Draft", "草稿")} />}
                </button>
                {(!unsaved(id) || tabs.length > 1 || chat.hasDraft(id)) && (
                  <Icon
                    disabled={chat.starting === id}
                    label={t(`Close ${name}`, `关闭${name}`)}
                    onClick={() =>
                      void chat.close(id).then(focusTab).catch(report)
                    }
                  >
                    <X />
                  </Icon>
                )}
              </div>
            )
          })}
        </div>
        <Icon
          label={fallback}
          disabled={chat.initializing}
          onClick={() => choose(newTab())}
        >
          <Plus />
        </Icon>
        <button
          ref={historyButton}
          className={"plain historyToggle" + (history ? " active" : "")}
          aria-expanded={history}
          onClick={() => (history ? dismiss() : showHistory(true))}
        >
          <History />
          {t("History", "历史")}
        </button>
        {!unsaved(thread) && actions(thread)}
      </div>
      <div className="chatBody">
        <div
          key={thread}
          id="chat-panel"
          className="chatPanel"
          role="tabpanel"
          aria-labelledby={"thread-" + thread}
        >
          {children}
        </div>
        {history && (
          <>
            <div className="historyBackdrop" onClick={dismiss} />
            <aside
              className="chatHistory"
              aria-label={t("Chat history", "对话历史")}
              onKeyDown={(e) => {
                if (e.key === "Escape") dismiss()
              }}
            >
              <header>
                <h2>{t("Chat history", "对话历史")}</h2>
                <Icon label={t("Close history", "关闭历史")} onClick={dismiss}>
                  <X />
                </Icon>
              </header>
              <label className="search">
                <Search />
                <input
                  autoFocus
                  type="search"
                  aria-label={t("Search chats", "搜索对话")}
                  placeholder={t("Search chats", "搜索对话")}
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <ul>
                {matches.map((c) => (
                  <li key={c.id}>
                    <button
                      className="plain"
                      aria-current={thread === c.id ? "page" : undefined}
                      onClick={() => choose(c.id)}
                    >
                      {tabs.includes(c.id) ? (
                        <Check aria-label={t("Open", "已打开")} />
                      ) : (
                        <span />
                      )}
                      {title(c.id)}
                    </button>
                    {actions(c.id)}
                  </li>
                ))}
              </ul>
              {!matches.length && (
                <p role="status">
                  {threads.length
                    ? t("No matching chats", "没有匹配的对话")
                    : t(
                        "Your saved chats will appear here.",
                        "已保存的对话将显示在这里。",
                      )}
                </p>
              )}
            </aside>
          </>
        )}
      </div>
      {rename && (
        <Rename
          title={t("Rename chat", "重命名对话")}
          initial={title(rename)}
          close={() => renaming(undefined)}
          save={(value) =>
            chat
              .rename(rename, value)
              .then(() => renaming(undefined))
              .catch(report)
          }
        />
      )}
    </div>
  )
}
