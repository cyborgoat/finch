import { memo } from "react"
import hljs from "highlight.js/lib/common"

export default memo(function Highlight({
  source,
  language,
}: {
  source: string
  language: string
}) {
  const name = language === "tsx" ? "typescript" : language
  if (!hljs.getLanguage(name) || source.length > 50000)
    return <code>{source}</code>
  const html = hljs.highlight(source, {
    language: name,
    ignoreIllegals: true,
  }).value
  return <code dangerouslySetInnerHTML={{ __html: html }} />
})
