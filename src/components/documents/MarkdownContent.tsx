import {
  createContext,
  lazy,
  memo,
  Suspense,
  useContext,
  type ReactNode,
} from "react"
import Markdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import { MarkdownFencedCodeBlock } from "./MarkdownFencedCodeBlock"
import "./markdown.css"

const Formula = lazy(() => import("./Formula"))

function math(source: string, display = false) {
  return (
    <Suspense fallback={<code>{source}</code>}>
      <Formula source={source} display={display} />
    </Suspense>
  )
}

const blocks: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  pre: ({ node, children }) => {
    const code = node?.children[0]
    if (code?.type !== "element" || code.tagName !== "code")
      return <pre>{children}</pre>
    const value = code.children[0]
    const source = value?.type === "text" ? value.value.replace(/\n$/, "") : ""
    const classes = code.properties.className
    const tag = Array.isArray(classes)
      ? classes.find((name) => String(name).startsWith("language-"))
      : undefined
    const language = tag
      ? String(tag).slice("language-".length).toLowerCase()
      : "text"
    if (language === "math") return math(source, true)
    return <MarkdownFencedCodeBlock language={language} source={source} />
  },
  code: ({ className, children }) =>
    className?.includes("math-inline") ? (
      math(String(children))
    ) : (
      <code className={className}>{children}</code>
    ),
  table: ({ children }) => (
    <div className="mdTable">
      <table>{children}</table>
    </div>
  ),
}

// Keep examples and partial streaming fences literal, including citation-like text.
export function mapProse(
  markdown: string,
  transform: (text: string) => string,
) {
  const code =
    /(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[ \t]*$|(?![\s\S]))|(`+)[^\n]*?\3)/gm
  let result = ""
  let start = 0
  for (const match of markdown.matchAll(code)) {
    result += transform(markdown.slice(start, match.index)) + match[0]
    start = match.index! + match[0].length
  }
  return result + transform(markdown.slice(start))
}

type RenderCitation = (code: string) => ReactNode
const CitationContext = createContext<RenderCitation | undefined>(undefined)

// Keep a stable component type so playback, typing and incoming deltas never
// unmount the trigger and its open hover card.
const chatBlocks: Components = {
  ...blocks,
  img: () => null,
  a: function ChatLink({ href, children }) {
    const citation = useContext(CitationContext)
    const code = href?.match(/^#finch-([TNS]\d+)$/)?.[1]
    return code && citation ? citation(code) : <>{children}</>
  },
}

export function MarkdownContent({
  children,
  citation,
}: {
  children: string
  citation?: RenderCitation
}) {
  return (
    <CitationContext.Provider value={citation}>
      <MarkdownBody chat={!!citation}>{children}</MarkdownBody>
    </CitationContext.Provider>
  )
}

const MarkdownBody = memo(function MarkdownBody({
  children,
  chat,
}: {
  children: string
  chat: boolean
}) {
  const source = mapProse(children, (text) => {
    const normalized = text
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, value) => "$" + value + "$")
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, value) => "$$" + value + "$$")
      .replace(
        /\$\$([\s\S]*?)\$\$/g,
        (_, value) => "\n\n$$\n" + value.trim() + "\n$$\n\n",
      )
    return chat
      ? normalized.replace(/\[\[([TNS]\d+)\]\]/g, "[$1](#finch-$1)")
      : normalized
  })
  return (
    <Markdown
      skipHtml
      urlTransform={(url, key) =>
        !chat &&
        key === "src" &&
        /^data:image\/(png|jpeg|gif|webp);base64,/i.test(url)
          ? url
          : defaultUrlTransform(url)
      }
      remarkPlugins={[remarkGfm, remarkMath]}
      components={chat ? chatBlocks : blocks}
    >
      {source}
    </Markdown>
  )
})
