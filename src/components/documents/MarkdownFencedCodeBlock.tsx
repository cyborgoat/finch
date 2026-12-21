import { Check, Copy } from "lucide-react"
import { lazy, memo, Suspense, useState } from "react"
import { report, useText } from "@/desktop/api"
import { MermaidDiagram } from "./MermaidDiagram"
import { codeLanguages } from "./codeLanguages"

const Highlight = lazy(() => import("./Highlight"))

export const MarkdownFencedCodeBlock = memo(function MarkdownFencedCodeBlock({
  language,
  source,
}: {
  language: string
  source: string
}) {
  const t = useText()
  const [copied, setCopied] = useState(false)
  const [showSource, setShowSource] = useState(false)
  const mermaid = language === "mermaid"
  const copyLabel = copied ? t("Copied", "已复制") : t("Copy code", "复制代码")
  async function copy() {
    await navigator.clipboard.writeText(source)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }
  const plain = <code>{source}</code>
  return (
    <div className="mdBlock">
      <div className="mdBlockTools">
        <span>
          {Object.hasOwn(codeLanguages, language)
            ? codeLanguages[language]
            : language}
        </span>
        {mermaid && (
          <button
            type="button"
            className="plain"
            onClick={() => setShowSource(!showSource)}
          >
            {showSource ? t("Diagram", "图表") : t("Source", "源码")}
          </button>
        )}
        <button
          type="button"
          className="plain"
          title={copyLabel}
          aria-label={copyLabel}
          onClick={() => void copy().catch(report)}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      {mermaid && !showSource ? (
        <MermaidDiagram source={source} />
      ) : (
        <pre>
          {mermaid || language === "text" ? (
            plain
          ) : (
            <Suspense fallback={plain}>
              <Highlight language={language} source={source} />
            </Suspense>
          )}
        </pre>
      )}
    </div>
  )
})
