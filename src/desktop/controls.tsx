import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { Select } from "@base-ui/react/select"
import { Tooltip } from "@base-ui/react/tooltip"
import { Check, ChevronDown, CircleQuestionMark, X } from "lucide-react"
import { useText, call, providerMessage, type Config } from "./api"

// A modal dialog makes popups mounted outside it inert.
const DialogContainer = createContext<
  RefObject<HTMLDialogElement | null> | undefined
>(undefined)

export function HelpTip({
  label,
  children,
}: {
  label: string
  children: string
}) {
  const container = useContext(DialogContainer)
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        className="icon helpTip"
        aria-label={label}
        delay={0}
        closeOnClick={false}
      >
        <CircleQuestionMark />
      </Tooltip.Trigger>
      <Tooltip.Portal container={container}>
        <Tooltip.Positioner
          positionMethod="fixed"
          sideOffset={6}
          className="helpPosition"
        >
          <Tooltip.Popup className="helpPopup">{children}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function Picker<T extends string>({
  value,
  options,
  onChange,
  label,
  showLabel,
  title,
  className,
}: {
  value: T
  options: readonly (readonly [T, string, string?])[]
  onChange: (value: T) => void
  label: string
  showLabel?: boolean
  title?: string
  className?: string
}) {
  const container = useContext(DialogContainer)
  const items = options.map(([value, label, detail]) => ({
    value,
    label,
    detail,
  }))
  const trigger = (
    <Select.Trigger
      className={`picker ${className ?? ""}`}
      aria-label={showLabel ? undefined : label}
      title={title}
    >
      <Select.Value className="pickerValue" />
      <Select.Icon>
        <ChevronDown />
      </Select.Icon>
    </Select.Trigger>
  )
  // A native dialog already isolates the page. A second scroll lock can resize it.
  return (
    <Select.Root<T>
      modal={!container}
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChange(next)
      }}
    >
      {showLabel ? (
        <div className="pickerField">
          <Select.Label>{label}</Select.Label>
          {trigger}
        </div>
      ) : (
        trigger
      )}
      <Select.Portal container={container}>
        <Select.Positioner
          className="pickerPosition"
          positionMethod={container ? "fixed" : "absolute"}
          align="start"
          sideOffset={4}
          alignItemWithTrigger={false}
        >
          <Select.Popup className="pickerPopup">
            {items.map((item) => (
              <Select.Item
                className="pickerItem"
                key={item.value}
                value={item.value}
              >
                <span>
                  <Select.ItemText>{item.label}</Select.ItemText>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                <Select.ItemIndicator>
                  <Check />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

export function Icon({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="icon"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const t = useText()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "wide" : ""}
      onKeyDownCapture={(e) => {
        // Let the open popup handle Escape before dismissing the native dialog.
        if (
          e.key === "Escape" &&
          e.currentTarget.querySelector(
            '.picker[aria-expanded="true"], .helpTip[data-popup-open]',
          )
        )
          e.preventDefault()
      }}
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <Icon label={t("Close", "关闭")} onClick={close}>
          <X />
        </Icon>
      </header>
      <DialogContainer.Provider value={ref}>
        {children}
      </DialogContainer.Provider>
    </dialog>
  )
}
export function Menu({
  label,
  icon,
  triggerClass = "plain",
  children,
}: {
  label: string
  icon: ReactNode
  triggerClass?: string
  children: ReactNode
}) {
  const [open, set] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function dismiss() {
    set(false)
    trigger.current?.focus()
  }
  function focusOption(step: number) {
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>(
        ".popover button:enabled",
      ) ?? [],
    )
    const index = items.findIndex((item) => item === document.activeElement)
    const start = step > 0 ? 0 : items.length - 1
    items[
      index < 0 ? start : (index + step + items.length) % items.length
    ]?.focus()
  }
  useEffect(() => {
    if (!open) return
    const hide = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) set(false)
    }
    document.addEventListener("pointerdown", hide)
    return () => document.removeEventListener("pointerdown", hide)
  }, [open])
  return (
    <div
      className="menu"
      ref={ref}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          dismiss()
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const step = e.key === "ArrowDown" ? 1 : -1
          if (open) focusOption(step)
          else {
            set(true)
            requestAnimationFrame(() => focusOption(step))
          }
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !ref.current?.contains(e.relatedTarget))
          set(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={triggerClass}
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        {icon}
      </button>
      {open && (
        <div className="popover" onClick={dismiss}>
          {children}
        </div>
      )}
    </div>
  )
}
export function Divider({ resize }: { resize: (n: number) => void }) {
  const t = useText()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Resize pane", "调整面板宽度")}
      tabIndex={0}
      className="divider"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.stopPropagation()
          resize(e.key === "ArrowRight" ? 10 : -10)
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.movementX)
      }}
    />
  )
}
export function Rename({
  initial,
  suggest,
  title,
  save,
  close,
}: {
  initial: string
  suggest?: { profile?: Config; id: string; setup: () => void }
  title: string
  save: (v: string) => Promise<void>
  close: () => void
}) {
  const [value, set] = useState(initial)
  const titleRequest = useRef<{ id: string; request: string } | undefined>(
    undefined,
  )
  useEffect(
    () => () => {
      const active = titleRequest.current
      titleRequest.current = undefined
      if (active) void call("cancel_title", active).catch(() => {})
    },
    [],
  )
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const t = useText()
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!pending && value.trim()) void save(value.trim())
        }}
      >
        <input
          autoFocus
          value={value}
          readOnly={pending}
          aria-label={title}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set(e.target.value)}
        />
        {suggest && (
          <div className="titleSuggestion">
            <button
              className="link"
              type="button"
              disabled={pending}
              onClick={async () => {
                if (!suggest.profile) return suggest.setup()
                const task = { id: suggest.id, request: crypto.randomUUID() }
                titleRequest.current = task
                setPending(true)
                setError("")
                try {
                  const next = await call("suggest_title", {
                    ...task,
                    profile: suggest.profile,
                  })
                  if (titleRequest.current === task) set(next)
                } catch (error) {
                  if (titleRequest.current === task)
                    setError(providerMessage(String(error), t))
                } finally {
                  if (titleRequest.current === task) {
                    titleRequest.current = undefined
                    setPending(false)
                  }
                }
              }}
            >
              {pending
                ? t("Suggesting…", "正在生成…")
                : suggest.profile
                  ? t("Suggest title with AI", "AI 推荐标题")
                  : t("Set up AI titles", "配置 AI 标题")}
            </button>
            {error && (
              <small role="alert" className="danger">
                {error}
              </small>
            )}
          </div>
        )}
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel", "取消")}
          </button>
          <button className="primary" disabled={pending || !value.trim()}>
            {t("Save", "保存")}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
