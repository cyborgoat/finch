import { repository } from "@/release"

export const paths = { en: "/", "zh-CN": "/zh-CN" }
export type Locale = keyof typeof paths
export type Localized = { locale: Locale }

export function translate(locale: Locale) {
  return <T>(en: T, zh: T) => (locale === "zh-CN" ? zh : en)
}

export function docsUrl(locale: Locale) {
  return repository + "/blob/main/docs/" + (locale === "zh-CN" ? "zh-CN/" : "")
}
