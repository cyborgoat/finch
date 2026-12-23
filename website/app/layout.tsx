import type { Metadata } from "next"
import type { ReactNode } from "react"
import "@fontsource-variable/geist"
import "./globals.css"

const title = "Finch — Record, transcribe and search your meetings"
const description =
  "Record meetings, correct names across a transcript, search your library and check AI answers against the audio. Free and open source for macOS and Windows."

export const metadata: Metadata = {
  metadataBase: new URL("https://finch.x21labs.com"),
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title,
    description,
    siteName: "Finch",
    type: "website",
    url: "/",
    images: [
      {
        url: "/social.png",
        width: 1200,
        height: 630,
        alt: "Finch showing a design review transcript with speaker labels",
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

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
