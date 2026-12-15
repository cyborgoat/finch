import { useEffect, useRef, useState, type ReactNode } from "react"
import { X } from "lucide-react"
import { useText } from "./api"
export function Icon({
  label,
  children,
  onClick,
  active = false,
  disabled = false,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={"icon " + (active ? "active" : "")}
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
      className={wide ? "wide" : ""}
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
      {children}
    </dialog>
  )
}
export function Menu({
  label,
  icon,
  children,
}: {
  label: string
  icon: ReactNode
  children: ReactNode
}) {
  const [open, set] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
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
        if (e.key === "Escape") set(false)
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !ref.current?.contains(e.relatedTarget))
          set(false)
      }}
    >
      <button
        className="plain"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        {icon}
      </button>
      {open && (
        <div className="popover" onClick={() => set(false)}>
          {children}
        </div>
      )}
    </div>
  )
}
export function Divider({
  side,
  resize,
}: {
  side: "left" | "right"
  resize: (n: number) => void
}) {
  const t = useText()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Resize pane", "调整面板宽度")}
      tabIndex={0}
      className={"divider " + side}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.stopPropagation()
          resize(
            (side === "left" ? 1 : -1) * (e.key === "ArrowRight" ? 10 : -10),
          )
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize((side === "left" ? 1 : -1) * e.movementX)
      }}
    />
  )
}
export function Rename({
  initial,
  title,
  save,
  close,
}: {
  initial: string
  title: string
  save: (v: string) => Promise<void>
  close: () => void
}) {
  const [value, set] = useState(initial)
  const t = useText()
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void save(value.trim())
        }}
      >
        <input
          autoFocus
          value={value}
          aria-label={title}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set(e.target.value)}
        />
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel", "取消")}
          </button>
          <button className="primary" disabled={!value.trim()}>
            {t("Save", "保存")}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
