import type { ReactNode } from "react"
import { SiteLayout, siteMetadata } from "../site-layout"

export const metadata = siteMetadata("zh-CN")

export default function Layout({ children }: { children: ReactNode }) {
  return <SiteLayout locale="zh-CN">{children}</SiteLayout>
}
