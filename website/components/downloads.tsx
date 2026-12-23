"use client"

import { useSyncExternalStore } from "react"
import {
  IconBrandAppleFilled,
  IconBrandWindowsFilled,
} from "@tabler/icons-react"
import { ArrowDownToLine } from "lucide-react"
import { Button } from "@/components/ui/button"
import { download } from "@/release"

const subscribe = () => () => {}
const icons = { macOS: IconBrandAppleFilled, Windows: IconBrandWindowsFilled }

export function desktop() {
  if (/iPhone|iPad|iPod|Android|Windows Phone/.test(navigator.userAgent)) return
  if (/Windows NT/.test(navigator.userAgent)) return "Windows"
  if (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2)
    return "macOS"
}

export function DownloadButton({
  compact = false,
  version,
}: {
  compact?: boolean
  version: string
}) {
  const platform = useSyncExternalStore(subscribe, desktop, () => undefined)
  const Icon = platform ? icons[platform] : ArrowDownToLine
  const label = platform ? "Download for " + platform : "Download Finch"
  return (
    <Button
      asChild
      variant={compact ? "outline" : "default"}
      size={compact ? "default" : "lg"}
    >
      <a
        href={platform ? download(platform, version) : "#download"}
        aria-label={label}
      >
        <Icon size={18} aria-hidden />
        {compact ? "Download" : label}
      </a>
    </Button>
  )
}

export function Downloads({ version }: { version: string }) {
  return (
    <div className="installers">
      {(["macOS", "Windows"] as const).map((platform) => {
        const Icon = icons[platform]
        return (
          <a key={platform} href={download(platform, version)}>
            <Icon size={26} aria-hidden />
            <span>
              Download for {platform}
              <small>
                {platform === "macOS"
                  ? "14.2+ · Apple Silicon and Intel · DMG"
                  : "10 and 11 · x64 · EXE"}
              </small>
            </span>
            <ArrowDownToLine size={19} aria-hidden />
          </a>
        )
      })}
    </div>
  )
}
