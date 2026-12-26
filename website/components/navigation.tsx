"use client"

import { useEffect, useRef, useState } from "react"
import { IconBrandGithub } from "@tabler/icons-react"
import { Languages, Menu, X } from "lucide-react"
import { DownloadButton } from "@/components/downloads"
import { repository } from "@/release"

import { docsUrl, paths, translate, type Localized } from "@/lib/i18n"

export function MainNavigation({
  version,
  locale,
}: Localized & { version: string }) {
  const t = translate(locale)
  const alternate = locale === "en" ? "zh-CN" : "en"
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const compact = window.matchMedia(
      "(width < 960px), (hover: none) and (pointer: coarse)",
    )
    const close = () => setOpen(false)
    function outside(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) close()
    }
    document.addEventListener("pointerdown", outside)
    compact.addEventListener("change", close)
    return () => {
      document.removeEventListener("pointerdown", outside)
      compact.removeEventListener("change", close)
    }
  }, [open])

  return (
    <nav
      ref={menu}
      aria-label={t("Main navigation", "主导航")}
      className="relative flex items-center gap-2 text-sm font-medium"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false)
          toggle.current?.focus()
        }
      }}
    >
      <a
        lang={alternate}
        hrefLang={alternate}
        href={paths[alternate]}
        onClick={(event) => {
          event.currentTarget.hash = window.location.hash
        }}
        className="nav-link gap-1.5 whitespace-nowrap"
      >
        <Languages size={16} aria-hidden />
        {t("简体中文", "English")}
      </a>
      <button
        ref={toggle}
        type="button"
        aria-label={
          open
            ? t("Close navigation", "收起导航")
            : t("Open navigation", "展开导航")
        }
        aria-expanded={open}
        aria-controls="main-links"
        onClick={() => setOpen((value) => !value)}
        className="nav-toggle size-11 cursor-pointer place-items-center rounded-md hover:bg-(--wash) focus-visible:outline-2"
      >
        {open ? (
          <X size={21} aria-hidden="true" />
        ) : (
          <Menu size={21} aria-hidden="true" />
        )}
      </button>
      <div
        id="main-links"
        className="nav-links"
        data-open={open}
        onClick={() => setOpen(false)}
      >
        <a href="#features" className="nav-link">
          {t("Features", "功能")}
        </a>
        <a href="#corrections" className="nav-link">
          {t("Corrections", "转写纠错")}
        </a>
        <a href="#shortcuts" className="nav-link">
          {t("Shortcuts", "快捷键")}
        </a>
        <a href="#privacy" className="nav-link">
          {t("Privacy", "隐私")}
        </a>
        <a href={docsUrl(locale) + "README.md"} className="nav-link">
          {t("Docs", "使用文档")}
        </a>
        <a href="#faq" className="nav-link">
          {t("FAQ", "常见问题")}
        </a>
        <a
          href={repository}
          className="nav-link nav-github"
          aria-label={t("Finch repository on GitHub", "Finch 的 GitHub 仓库")}
        >
          <IconBrandGithub size={19} aria-hidden="true" />
          <span className="nav-github-label">GitHub</span>
        </a>
        <DownloadButton locale={locale} compact version={version} />
      </div>
    </nav>
  )
}
