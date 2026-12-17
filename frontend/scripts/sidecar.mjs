import {
  copyFileSync,
  chmodSync,
  mkdirSync,
  existsSync,
  readFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
const arch = { arm64: "aarch64", x64: "x86_64" }[process.arch]
const windows = process.platform === "win32"
const platform = windows ? "pc-windows-msvc.exe" : "apple-darwin"
if (!arch || (!windows && process.platform !== "darwin"))
  throw Error("Build on macOS or Windows")
const target = "src-tauri/bin/ffmpeg-" + arch + "-" + platform
mkdirSync("src-tauri/bin", { recursive: true })
const local = "src-tauri/bin/audio-ffmpeg" + (windows ? ".exe" : "")
const require = createRequire(import.meta.url)
copyFileSync(
  process.env.FINCH_FFMPEG_PATH ||
    (existsSync(local) ? local : require("@ffmpeg-installer/ffmpeg").path),
  target,
)
chmodSync(target, 0o755)

const base = "src-tauri/models/"
const manifest = JSON.parse(readFileSync(base + "manifest.json", "utf8"))
for (const model of [manifest.segmentation, manifest.embedding]) {
  const hash = createHash("sha256")
    .update(readFileSync(base + model.file))
    .digest("hex")
  if (hash !== model.sha256)
    throw Error("Speaker model checksum mismatch: " + model.name)
}
