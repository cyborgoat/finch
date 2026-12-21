import { useEffect, useState } from "react"
import { useText } from "@/desktop/api"
import { useDocumentDarkMode } from "./useDocumentDarkMode"

export function MermaidDiagram({ source }: { source: string }) {
  const t = useText()
  const dark = useDocumentDarkMode()
  const [image, setImage] = useState<{ source: string; url: string }>()
  useEffect(() => {
    let cancelled = false
    // A streaming fence can change every few milliseconds.
    const timer = window.setTimeout(async () => {
      try {
        const { default: mermaid } = await import("mermaid")
        if (cancelled) return
        mermaid.initialize({
          startOnLoad: false,
          theme: dark ? "dark" : "default",
          securityLevel: "strict",
          htmlLabels: false,
          suppressErrorRendering: true,
        })
        const { svg } = await mermaid.render(
          "diagram-" + crypto.randomUUID(),
          source,
        )
        // Keep the generated SVG isolated from the app's DOM and event handlers.
        if (!cancelled)
          setImage({
            source,
            url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
          })
      } catch {
        if (!cancelled) setImage({ source, url: "" })
      }
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [source, dark])
  if (!image?.url || image.source !== source)
    return (
      <pre>
        <code>{source}</code>
      </pre>
    )
  return (
    <img
      className="mdDiagram"
      src={image.url}
      alt={t("Mermaid diagram", "Mermaid 图表")}
      onError={() => setImage(undefined)}
    />
  )
}
