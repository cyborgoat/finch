import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"

export function InlineCitation({
  label,
  preview,
  onClick,
}: {
  label: string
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
            aria-label={label}
            aria-description={preview}
            onClick={onClick}
          />
        }
      >
        {label}
      </HoverCardTrigger>
      <HoverCardContent side="top">
        <strong>{label}</strong>
        <p>{preview}</p>
      </HoverCardContent>
    </HoverCard>
  )
}
