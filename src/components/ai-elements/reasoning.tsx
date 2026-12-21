import { memo, useLayoutEffect, useRef, useState } from "react"
import { Brain, LoaderCircle } from "lucide-react"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

export const Reasoning = memo(function Reasoning({
  streaming,
  label,
  children,
}: {
  streaming: boolean
  label: string
  children: string
}) {
  const [open, setOpen] = useState<boolean>()
  const body = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const lastTop = useRef(0)
  const expanded = open ?? streaming
  useLayoutEffect(() => {
    const el = body.current
    if (!el || !streaming || !expanded) return
    follow.current = true
    let frame: number | undefined
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    function advance() {
      frame = undefined
      if (!el || !follow.current) return
      const end = el.scrollHeight - el.clientHeight
      const gap = end - el.scrollTop
      if (gap <= 0) return
      // Use one moving target. Restarting native smooth scrolling for each
      // token makes long replies stall and then jump.
      el.scrollTop =
        reduced.matches || gap < 3 ? end : end - Math.min(70, gap * 0.72)
      lastTop.current = el.scrollTop
      if (end - el.scrollTop >= 1) frame = requestAnimationFrame(advance)
    }
    const resize = new ResizeObserver(() => {
      if (frame === undefined && follow.current)
        frame = requestAnimationFrame(advance)
    })
    resize.observe(el.firstElementChild!)
    el.scrollTop = el.scrollHeight
    lastTop.current = el.scrollTop
    return () => {
      resize.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [streaming, expanded])
  return (
    <TraceCollapsible open={expanded} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger className="plain">
        <TraceLine status={streaming ? "running" : undefined}>
          <TraceIcon>
            {streaming ? <LoaderCircle className="spin" /> : <Brain />}
          </TraceIcon>
          <TraceTitle>{label}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div
          ref={body}
          className="reasoningText"
          tabIndex={0}
          onScroll={({ currentTarget: el }) => {
            if (el.scrollTop < lastTop.current - 1) follow.current = false
            else if (el.scrollHeight - el.scrollTop - el.clientHeight < 2)
              follow.current = true
            lastTop.current = el.scrollTop
          }}
        >
          <div>{children}</div>
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
})
