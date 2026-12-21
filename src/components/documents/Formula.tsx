import { memo } from "react"
import katex from "katex"
import "katex/dist/katex.min.css"

export default memo(function Formula({
  source,
  display,
}: {
  source: string
  display: boolean
}) {
  try {
    // Rich-text Markdown can escape punctuation such as subscripts.
    const html = katex.renderToString(source.replace(/\\([_=*])/g, "$1"), {
      displayMode: display,
      trust: false,
      maxSize: 20,
      strict: "ignore",
    })
    return (
      <span
        className={display ? "mdFormula" : undefined}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    )
  } catch {
    return <code>{source}</code>
  }
})
