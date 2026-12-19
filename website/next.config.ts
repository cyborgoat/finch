import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { NextConfig } from "next"

// Browsers can reuse a cached video even after the HTML has been refreshed.
const demos = join(__dirname, "public", "demo")
const revision = createHash("sha256")
for (const file of readdirSync(demos).sort()) {
  revision.update(file).update(readFileSync(join(demos, file)))
}

const config: NextConfig = {
  env: { FINCH_DEMO_REVISION: revision.digest("hex").slice(0, 12) },
  output: "export",
  outputFileTracingRoot: __dirname,
  turbopack: { root: __dirname },
  images: { unoptimized: true },
}

export default config
