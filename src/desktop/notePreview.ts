export function notePreview(markdown: string) {
  return markdown
    .slice(0, 1500)
    .replace(/^(?:\s*```.*|\s*[-=*_ |:]{3,})$/gm, "")
    .replace(
      /^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/gm,
      "",
    )
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*|__|~~|[`|]|(?<!\w)[*_]|[*_](?!\w)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
