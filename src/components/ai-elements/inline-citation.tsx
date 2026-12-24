import { Play } from "lucide-react"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"

export function InlineCitation({
  label,
  playLabel,
  preview,
  onClick,
}: {
  label: string
  playLabel?: string
  preview: string
  onClick: () => void
}) {
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={100}
        render={
          <button
            type="button"
            className="citation"
            data-slot="inline-citation"
            aria-label={playLabel ? playLabel + " · " + label : label}
            aria-description={preview}
            onClick={onClick}
          />
        }
      >
        {playLabel && <Play size={12} />}
        {label}
      </HoverCardTrigger>
      <HoverCardContent side="top">
        <strong>{label}</strong>
        <p>{preview}</p>
      </HoverCardContent>
    </HoverCard>
  )
}
