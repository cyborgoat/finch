import {
  BlockTypeSelect,
  ButtonWithTooltip,
  BoldItalicUnderlineToggles,
  ChangeCodeMirrorLanguage,
  codeBlockPlugin,
  codeMirrorPlugin,
  CodeToggle,
  ConditionalContents,
  CreateLink,
  headingsPlugin,
  imagePlugin,
  InsertCodeBlock,
  InsertImage,
  InsertTable,
  InsertThematicBreak,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  ListsToggle,
  markdownShortcutPlugin,
  MDXEditor,
  quotePlugin,
  Separator,
  tablePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
  UndoRedo,
  DiffSourceToggleWrapper,
  diffSourcePlugin,
  type MDXEditorMethods,
} from "@mdxeditor/editor"
import { forwardRef, useEffect, useState, useRef } from "react"
import { Ellipsis } from "lucide-react"
import { useText } from "@/desktop/api"
import { cn } from "@/lib/utils"

import "@mdxeditor/editor/style.css"

import { useDocumentDarkMode } from "./useDocumentDarkMode"
import { codeLanguages } from "./codeLanguages"

function ExtraTools() {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const t = useText()
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", outside)
    return () => document.removeEventListener("pointerdown", outside)
  }, [open])
  return (
    <div
      className="extraTools"
      ref={container}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false)
          trigger.current?.focus()
        }
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false)
      }}
    >
      <ButtonWithTooltip
        ref={trigger}
        title={t("More formatting", "更多格式")}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis />
      </ButtonWithTooltip>
      <div
        className="insertTools"
        data-open={open}
        onClick={() => setOpen(false)}
      >
        <InsertImage />
        <InsertTable />
        <InsertCodeBlock />
        <InsertThematicBreak />
      </div>
    </div>
  )
}

function NoteEditorToolbar() {
  return (
    <DiffSourceToggleWrapper options={["rich-text", "source"]}>
      <ConditionalContents
        options={[
          {
            when: (editor) => editor?.editorType === "codeblock",
            contents: () => <ChangeCodeMirrorLanguage />,
          },
          {
            fallback: () => (
              <>
                <UndoRedo />
                <Separator />
                <BlockTypeSelect />
                <Separator />
                <BoldItalicUnderlineToggles />
                <CodeToggle />
                <Separator />
                <ListsToggle />
                <Separator />
                <CreateLink />
                <ExtraTools />
              </>
            ),
          },
        ]}
      />
    </DiffSourceToggleWrapper>
  )
}

const InitializedMDXEditor = forwardRef<
  MDXEditorMethods,
  React.ComponentProps<typeof MDXEditor>
>((props, ref) => {
  const isDark = useDocumentDarkMode()
  const t = useText()

  return (
    <MDXEditor
      {...props}
      ref={ref}
      translation={(key, fallback) => {
        if (key === "toolbar.source") return t(fallback, "Markdown 源码")
        if (key === "toolbar.richText") return t(fallback, "富文本")
        return fallback
      }}
      className={cn(
        "mdx-note-mdxeditor",
        isDark && "dark-theme",
        props.className,
      )}
      plugins={[
        headingsPlugin(),
        listsPlugin(),
        quotePlugin(),
        thematicBreakPlugin(),
        linkPlugin(),
        linkDialogPlugin(),
        tablePlugin(),
        imagePlugin(),
        codeBlockPlugin({ defaultCodeBlockLanguage: "text" }),
        codeMirrorPlugin({ codeBlockLanguages: codeLanguages }),
        diffSourcePlugin({ viewMode: "rich-text" }),
        markdownShortcutPlugin(),
        toolbarPlugin({
          toolbarClassName: "mdxeditor-toolbar mdx-note-toolbar",
          toolbarContents: () => <NoteEditorToolbar />,
        }),
      ]}
    />
  )
})

InitializedMDXEditor.displayName = "InitializedMDXEditor"

export { InitializedMDXEditor }
