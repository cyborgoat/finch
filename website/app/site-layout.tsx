import type { Metadata } from "next"
import type { ReactNode } from "react"
import { paths, translate, type Locale } from "@/lib/i18n"
import "@fontsource-variable/geist"
import "./globals.css"

export function siteMetadata(locale: Locale): Metadata {
  const t = translate(locale)
  const title = t(
    "Finch — Record, transcribe and search your meetings",
    "Finch — 会议录音、转写与搜索",
  )
  const description = t(
    "Record meetings, correct names across a transcript, search your library and check AI answers against the audio. Free and open source for macOS and Windows.",
    "用 Finch 录下会议，批量更正人名，搜索录音库，回听原声核对 AI 回答。免费开源，支持 macOS 和 Windows。",
  )

  return {
    metadataBase: new URL("https://finch.x21labs.com"),
    title,
    description,
    alternates: {
      canonical: paths[locale],
      languages: { ...paths, "x-default": "/" },
    },
    openGraph: {
      title,
      description,
      siteName: "Finch",
      type: "website",
      url: paths[locale],
      locale: t("en_US", "zh_CN"),
      images: [
        {
          url: "/social.png",
          width: 1200,
          height: 630,
          alt: t(
            "Finch showing a design review transcript with speaker labels",
            "Finch 中标有发言人的设计评审会议转写",
          ),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/social.png"],
    },
  }
}

export function SiteLayout({
  children,
  locale,
}: {
  children: ReactNode
  locale: Locale
}) {
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  )
}
