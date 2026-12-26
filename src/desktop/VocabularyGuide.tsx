import { useState } from "react"
import { Check, ChevronRight, Copy } from "lucide-react"
import { useText } from "./api"
import txt from "./examples/vocabulary.txt?raw"
import csv from "./examples/vocabulary.csv?raw"
import tsv from "./examples/vocabulary.tsv?raw"

const examples = { TXT: txt, CSV: csv, TSV: tsv }

export function VocabularyGuide() {
  const t = useText()
  const [format, select] = useState<keyof typeof examples>("CSV")
  const [copy, setCopy] = useState<"ready" | "copied" | "failed">("ready")
  const example = examples[format].trimEnd()
  async function copyExample() {
    try {
      await navigator.clipboard.writeText(example)
      setCopy("copied")
    } catch {
      setCopy("failed")
    }
  }
  return (
    <details className="vocabularyFormat" onToggle={() => setCopy("ready")}>
      <summary>
        <ChevronRight aria-hidden />
        {t("File format guide", "文件格式指南")}
        <span>TXT · CSV · TSV</span>
      </summary>
      <div className="stack">
        <header>
          <div role="group" aria-label={t("File format", "文件格式")}>
            {(["TXT", "CSV", "TSV"] as const).map((type) => (
              <button
                type="button"
                key={type}
                aria-pressed={format === type}
                onClick={() => {
                  select(type)
                  setCopy("ready")
                }}
              >
                {type}
              </button>
            ))}
          </div>
          <button type="button" className="link" onClick={copyExample}>
            {copy === "copied" ? <Check /> : <Copy />}
            {copy === "copied"
              ? t("Copied", "已复制")
              : t("Copy example", "复制示例")}
          </button>
        </header>
        {format === "TXT" ? (
          <p>
            {t(
              "Save as .txt with one preferred spelling per line and no header. Commas are part of the name. Use CSV or TSV to include alternate spellings.",
              "保存为 .txt 文件，每行一个正确拼写，无需表头。逗号会保留在词条中。要添加其他写法，请使用 CSV 或 TSV。",
            )}
          </p>
        ) : (
          <p>
            {t(
              "Put the preferred spelling in the first column. Each additional column can hold one spelling found in transcripts. Use the example header or omit it.",
              "第一列填写正确拼写，之后每列可填一个转写中出现的写法。可沿用示例表头，也可以省略表头。",
            )}{" "}
            {format === "CSV"
              ? t(
                  'Save as .csv with commas between fields. Enclose names containing commas or double quotes in double quotes. Write each internal quote twice ("").',
                  '保存为 .csv，用英文逗号分隔各列。含英文逗号或双引号的字段用英文双引号括起来，字段内的双引号写两次（""）。',
                )
              : t(
                  "Save as .tsv with a tab between columns. Spaces stay within the same field. Copying this example preserves the tabs.",
                  "保存为 .tsv，用制表符（Tab）分隔各列。空格不会分列。复制示例时会保留制表符。",
                )}
          </p>
        )}
        <pre>
          <code>{example}</code>
        </pre>
        {copy === "failed" && (
          <span className="danger" role="alert">
            {t(
              "Select the example and copy it manually.",
              "请选择示例文字并手动复制。",
            )}
          </span>
        )}
        <p>
          {t(
            "Save as UTF-8, up to 5 MiB and 10,000 data rows. Each spelling must fit on one line and contain at most 100 characters. Blank lines are ignored.",
            "请使用 UTF-8 编码，文件不超过 5 MiB，最多 10,000 行数据。每个拼写限一行，最多 100 个字符。空白行会自动忽略。",
          )}
        </p>
      </div>
    </details>
  )
}
