export const repository = "https://github.com/x21labs/finch"
export const installers = {
  macOS: "Finch.dmg",
  Windows: "Finch-Setup.exe",
}

export function download(platform: keyof typeof installers) {
  return repository + "/releases/latest/download/" + installers[platform]
}
