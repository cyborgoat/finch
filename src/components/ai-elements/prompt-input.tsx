import { useLayoutEffect, type ReactNode, type RefObject } from "react"
import { ArrowUp } from "lucide-react"
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group"

export function PromptInput({
  input,
  value,
  label,
  placeholder,
  onChange,
  onSend,
  children,
  footer,
}: {
  input: RefObject<HTMLTextAreaElement | null>
  value: string
  label: string
  placeholder: string
  onChange: (value: string) => void
  onSend: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  useLayoutEffect(() => {
    const area = input.current
    if (!area || CSS.supports("field-sizing", "content")) return
    // Older webviews need an explicit height, including after a tab switch.
    const size = () => {
      area.style.height = "auto"
      area.style.height = area.scrollHeight + "px"
    }
    size()
    window.addEventListener("resize", size)
    return () => window.removeEventListener("resize", size)
  }, [input, value])
  return (
    <form
      className="composer"
      data-slot="prompt-input"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          ref={input}
          rows={1}
          value={value}
          aria-label={label}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault()
              onSend()
            }
          }}
        />
        <div className="chatTools">{children}</div>
      </InputGroup>
      {footer}
    </form>
  )
}

export function Suggestion({
  children,
  onClick,
}: {
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="chatSuggestion"
      data-slot="suggestion"
      onClick={onClick}
    >
      {children}
      <ArrowUp />
    </button>
  )
}
