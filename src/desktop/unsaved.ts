import { message } from "@tauri-apps/plugin-dialog"
import { report, type useText } from "./api"

export type ExitGuard = { canLeave: () => Promise<boolean> }

export async function resolveUnsaved(
  t: ReturnType<typeof useText>,
  question: string,
  save: () => Promise<boolean>,
) {
  const yes = t("Save", "保存")
  const no = t("Discard", "放弃更改")
  try {
    const choice = await message(question, {
      title: t("Unsaved changes", "有未保存的更改"),
      kind: "warning",
      buttons: { yes, no, cancel: t("Keep editing", "继续编辑") },
    })
    if (choice === yes || choice === "Yes") return await save()
    return choice === no || choice === "No"
  } catch (error) {
    report(error)
    return false
  }
}
