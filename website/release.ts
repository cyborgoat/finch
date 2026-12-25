export const repository = "https://github.com/x21labs/finch"
export type Platform = "macOS" | "Windows"

export function releaseTag(tag = process.env.FINCH_RELEASE_TAG) {
  return tag && /^v\d+\.\d+\.\d+$/.test(tag) ? tag : "v0.0.10"
}

export function download(platform: Platform, tag: string) {
  if (platform === "macOS") {
    return repository + "/releases/latest/download/Finch.dmg"
  }
  const version = tag.replace(/^v/, "")
  return `${repository}/releases/download/${tag}/Finch-${version}-x64-setup.exe`
}
