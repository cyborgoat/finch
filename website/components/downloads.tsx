"use client"

import { useSyncExternalStore } from "react"
import {
  IconBrandAppleFilled,
  IconBrandWindowsFilled,
} from "@tabler/icons-react"
import { ArrowDownToLine } from "lucide-react"
import { Button } from "@/components/ui/button"
import { download, type Platform } from "@/release"
import { translate, type Localized, type Locale } from "@/lib/i18n"

function downloadLabel(locale: Locale, platform?: Platform) {
  const t = translate(locale)
  return platform
    ? t("Download for " + platform, "下载 " + platform + " 版")
    : t("Download Finch", "下载 Finch")
}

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
  locale,
  version,
}: Localized & {
  compact?: boolean
  version: string
}) {
  const platform = useSyncExternalStore(subscribe, desktop, () => undefined)
  const Icon = platform ? icons[platform] : ArrowDownToLine
  const label = downloadLabel(locale, platform)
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
        {compact ? translate(locale)("Download", "下载") : label}
      </a>
    </Button>
  )
}

export function Downloads({
  version,
  locale,
}: Localized & { version: string }) {
  const t = translate(locale)
  return (
    <div className="installers">
      {(["macOS", "Windows"] as const).map((platform) => {
        const Icon = icons[platform]
        return (
          <a key={platform} href={download(platform, version)}>
            <Icon size={26} aria-hidden />
            <span>
              {downloadLabel(locale, platform)}
              <small>
                {platform === "macOS"
                  ? t(
                      "14.2+ · Apple Silicon and Intel · DMG",
                      "14.2 及以上 · Apple 芯片和 Intel · DMG",
                    )
                  : t("10 and 11 · x64 · EXE", "10 和 11 · x64 · EXE")}
              </small>
            </span>
            <ArrowDownToLine size={19} aria-hidden />
          </a>
        )
      })}
    </div>
  )
}
