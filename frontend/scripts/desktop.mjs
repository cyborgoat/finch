import { execFileSync, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const require = createRequire(import.meta.url)
const env = { ...process.env }
// Xcode 27.2 and 27.3 can emit unaligned Mach-O string pools for Rust proc macros.
// Use the previous SDK with Rust's linker when both are installed.
if (process.platform === "darwin" && !env.RUSTFLAGS && !env.SDKROOT) {
  const sdk = "/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk"
  const rust = execFileSync("rustc", ["--print", "sysroot"], {
    encoding: "utf8",
  }).trim()
  const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(
    /host: (.*)/,
  )[1]
  const lld = join(rust, "lib", "rustlib", host, "bin", "gcc-ld", "ld64.lld")
  if (
    existsSync(sdk) &&
    existsSync(lld) &&
    execFileSync("xcrun", ["--sdk", "macosx", "--show-sdk-version"], {
      encoding: "utf8",
    }).match(/^27\.[23]\b/)
  ) {
    env.SDKROOT = sdk
    env.RUSTFLAGS = "-C link-arg=-fuse-ld=" + lld
  }
}
const cli = join(
  dirname(require.resolve("@tauri-apps/cli/package.json")),
  "tauri.js",
)
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  env,
  stdio: "inherit",
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
