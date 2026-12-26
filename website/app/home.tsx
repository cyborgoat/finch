import Image from "next/image"
import { MainNavigation } from "@/components/navigation"
import { CorrectionDemo } from "@/components/correction-demo"
import { Shortcuts } from "@/components/shortcuts"
import {
  ArrowUpRight,
  ChevronDown,
  ListChecks,
  Pin,
  Scissors,
  TextCursorInput,
  StickyNote,
  Gauge,
  TriangleAlert,
} from "lucide-react"
import { Downloads, DownloadButton } from "@/components/downloads"
import { Examples, HeroDemo } from "@/components/showcase"
import { releaseTag, repository } from "@/release"

import { docsUrl, paths, translate, type Localized } from "@/lib/i18n"

export default function Home({ locale }: Localized) {
  const t = translate(locale)
  const docs = docsUrl(locale)
  const highlights = [
    [
      ListChecks,
      t("Find the next steps", "明确下一步"),
      t(
        "Ask Chat for action items or a meeting summary. Follow the citations back to the conversation to check who promised what.",
        "请 Finch 列出待办事项或总结会议。沿着引用回到讨论现场，核对谁答应了做什么。",
      ),
    ],
    [
      Pin,
      t("Keep a project close", "置顶项目录音"),
      t(
        "Pin recordings and filter by transcript, notes or processing status. Scan previews, durations and note counts. Under Rename, review an AI title before saving it.",
        "置顶常用录音，按有无转写、笔记或处理状态筛选。在列表中预览内容、时长和笔记数。重命名时，还能先看看 AI 建议的标题。",
      ),
    ],
    [
      Gauge,
      t("Pick up where you left off", "接着上次的位置听"),
      t(
        "Finch remembers your place in each recording and your preferred speed. Search a transcript to see matches on the waveform. Turn on Include variants to find similar spellings and sounds.",
        "Finch 会记住每条录音的播放位置和你常用的倍速。搜索转写时，波形图会标出匹配位置。打开「包含变体」，还能找到拼写或读音相近的词。",
      ),
    ],
    [
      TextCursorInput,
      t("Work with a single sentence", "选中一句话再操作"),
      t(
        "Select words to correct them, copy them with a timestamp or ask Finch to explain or translate the passage. Show original reveals the wording before your first edit.",
        "选中文字后，可以直接更正、连同时间戳一起复制，或让 Finch 解释、翻译这段话。点击「查看原文」可看到第一次编辑前的文字。",
      ),
    ],
    [
      StickyNote,
      t("Collect follow-ups as you listen", "边听边记下待确认的事"),
      t(
        "Attach a side note to a line. Ask Chat to turn several annotations into a recap with citations or list the questions you still need to answer.",
        "给某句话加上旁注。让 Finch 把多条旁注整理成带引用的回顾，或列出还没解决的问题。",
      ),
    ],
    [
      Scissors,
      t("Make a shorter copy", "剪出一个短版"),
      t(
        "Trim the start and end or remove long silences. Choose Save a copy to keep the original recording, transcript and notes intact.",
        "剪掉开头和结尾，或移除长时间的静音。选择「另存为副本」，保留原录音、转写和笔记。",
      ),
    ],
  ] as const

  const questions = [
    [
      t("Is Finch free?", "Finch 免费吗？"),
      t(
        "Yes. Finch is open source under the MIT license. You can record and write notes without an account. A model provider you choose may charge for usage.",
        "免费。Finch 采用 MIT 许可证开源，无需注册即可录音和写笔记。你选择的模型服务商可能会按用量收费。",
      ),
    ],
    [
      t("Can I use Finch offline?", "可以离线使用吗？"),
      t(
        <>
          Recording, playback, editing, speaker separation and manual notes work
          offline. For offline transcription, generated notes and chat,{" "}
          <a href={docs + "local-ollama.md"}>set up local models with Ollama</a>
          .
        </>,
        <>
          录音、播放、剪辑、区分说话人和手动写笔记都能离线完成。要离线转写、生成笔记和对话，请
          <a href={docs + "local-ollama.md"}>用 Ollama 配置本地模型</a>。
        </>,
      ),
    ],
    [
      t("How do I keep recording while I work?", "怎样一边工作一边录音？"),
      t(
        <>
          Choose Minimize in the recorder. Drag the timer out of the way, pause
          for a break or choose Restore Finch to return to the full window. Stop
          and review lets you listen before saving.{" "}
          <a href={docs + "features.md#record-or-import"}>Recording guide</a>.
        </>,
        <>
          在录音窗口选择「最小化」。悬浮计时器可以拖动，也可以用来暂停录音。点击「还原
          Finch」回到主窗口。选择「停止并预览」即可在保存前试听。
          <a href={docs + "features.md#record-or-import"}>查看录音指南</a>。
        </>,
      ),
    ],
    [
      t("How do I transcribe my first recording?", "怎样转写第一条录音？"),
      t(
        <>
          Open Settings → Speech models. Choose Setup guide for examples using
          Ollama, a hosted API or your own server. Save the profile, then choose
          Transcribe on a recording. For generated notes and Chat, add a profile
          under Settings → Language models. Once setup is complete, close
          Settings to continue your task.{" "}
          <a href={docs + "quickstart.md#manage-api-profiles"}>
            See the setup guide
          </a>
          .
        </>,
        <>
          打开「设置 → 语音模型 → 配置指南」，选择 Ollama、托管 API
          或自己的服务器。保存配置后，在录音中选择「转写」。要生成笔记或使用对话，请在「设置
          → 语言模型」中添加配置。完成后关闭设置，回到录音继续操作。
          <a href={docs + "quickstart.md#manage-api-profiles"}>查看配置指南</a>
          。
        </>,
      ),
    ],
    [
      t(
        "Can I ask what one person said about a topic?",
        "能查到某个人对一个话题说了什么吗？",
      ),
      t(
        <>
          Yes. Give the speaker a name in the transcript, then open Chat and ask
          “What did June say about the import button?” Select a cited timestamp
          to hear her exact words. You can ask follow-up questions as you go,
          stop a reply or retry it.{" "}
          <a href={docs + "features.md#ask-about-a-recording"}>
            Learn about Chat
          </a>
          .
        </>,
        <>
          可以。先在转写中给说话人命名，再打开对话，问「June
          对导入按钮说了什么？」点击回答引用的时间戳即可回听原话。你还可以继续追问、停止回答或重试。
          <a href={docs + "features.md#ask-about-a-recording"}>了解对话功能</a>
          。
        </>,
      ),
    ],
    [
      t(
        "Will Finch change my transcript automatically?",
        "Finch 会自动修改转写吗？",
      ),
      t(
        <>
          No. Select a word and choose Find variants for an offline search, or
          use Check spelling to review likely errors. Finch leaves uncertain
          matches unchecked. Review them before applying any edits. You can use
          the pencil to make a manual correction offline.{" "}
          <a href={docs + "features.md#correct-a-transcript"}>
            See the correction guide
          </a>
          .
        </>,
        <>
          不会。选中词语，点击 Find variants
          即可离线查找变体。也可以用「检查拼写」找出可能的错误。核对后自行勾选要应用的更正。点击铅笔图标也能离线手动修改。
          <a href={docs + "features.md#correct-a-transcript"}>查看纠错指南</a>。
        </>,
      ),
    ],
    [
      t("Can I change the theme or text size?", "可以调整主题或字号吗？"),
      t(
        <>
          Under Settings → Appearance, choose Light, Dark or System. Adjust the
          spacing and reading size to suit your screen. Settings → Shortcuts
          lists the keys for your computer.{" "}
          <a href={docs + "features.md#keyboard-shortcuts"}>See shortcuts</a>.
        </>,
        <>
          在「设置 →
          外观」中选择浅色、深色或跟随系统，也可以调整界面密度和阅读字号。「设置
          → 快捷键」中列出了适用于本机的快捷键。
          <a href={docs + "features.md#keyboard-shortcuts"}>查看快捷键</a>。
        </>,
      ),
    ],
    [
      t("Which languages does Finch support?", "Finch 支持哪些语言？"),
      t(
        "The interface is available in English and Chinese. For transcription, select English, Chinese or automatic language detection. Other spoken languages depend on the speech model you choose.",
        "界面支持英文和简体中文。转写时可以选择英语、中文或自动检测。能否识别其他语言取决于所用的语音模型。",
      ),
    ],
    [
      t(
        "Why do I see a warning when installing Finch?",
        "安装 Finch 时为什么会看到警告？",
      ),
      t(
        "The Mac app is ad hoc signed and hasn’t been notarized by Apple. The Windows installer is unsigned. Your system may warn you or block installation. Only download Finch from this site or the official x21labs GitHub release.",
        "Mac 版使用临时签名，尚未通过 Apple 公证。Windows 安装程序尚未签名。系统可能会发出警告或阻止安装。请只从本站或 x21labs 官方 GitHub 发布页下载 Finch。",
      ),
    ],
  ] as const

  const version = releaseTag()
  const badge = (
    <a className="badge" href={repository + "/releases/tag/" + version}>
      {version}
    </a>
  )
  return (
    <>
      <a href="#main" className="skip">
        {t("Skip to content", "跳到正文")}
      </a>
      <aside
        aria-label={t("Installation notice", "安装提示")}
        className="border-b border-amber-200 bg-amber-50 text-amber-950"
      >
        <div className="wrap flex justify-center gap-2 py-2.5 text-sm">
          <TriangleAlert size={15} aria-hidden className="mt-0.5" />
          <p>
            <strong className="font-semibold">
              {t("Finch is under development.", "Finch 仍在开发中。")}
            </strong>{" "}
            {t(
              "The Mac app isn’t notarized and the Windows installer is unsigned.",
              "Mac 版尚未通过 Apple 公证，Windows 安装程序尚未签名。",
            )}{" "}
            <a
              className="whitespace-nowrap font-medium underline underline-offset-3"
              href={docs + "quickstart.md#install-a-release"}
            >
              {t("Installation guide", "安装指南")}
            </a>
          </p>
        </div>
      </aside>
      <header>
        <div className="wrap bar">
          <a className="brand" href={paths[locale]}>
            <Image src="/finch.svg" width={32} height={32} alt="" />
            Finch
          </a>
          <MainNavigation locale={locale} version={version} />
        </div>
      </header>
      <main className="wrap" id="main">
        <section className="hero" aria-labelledby="headline">
          <div className="intro">
            <p className="kicker">
              {t(
                "Meeting notes for macOS and Windows",
                "适用于 macOS 和 Windows 的会议笔记工具",
              )}
            </p>
            <h1 id="headline">
              {t("Your meetings.", "会议录下来，")}
              <br /> <span>{t("In writing.", "要点随时查。")}</span>
            </h1>
            <p className="description">
              {t(
                "Record a conversation, search the transcript and ask Finch what the team decided. Jump back to the audio to hear the exact words.",
                "录下讨论，搜索转写，问问 Finch 团队做了哪些决定。点击时间戳，回听当时的原话。",
              )}
            </p>
            <DownloadButton locale={locale} version={version} />
            <div className="availability">
              {badge} <span>{t("Free and open source", "免费开源")}</span>
            </div>
          </div>
          <HeroDemo locale={locale} />
        </section>
        <section
          className="split corrections"
          id="corrections"
          aria-labelledby="corrections-title"
        >
          <div className="prose">
            <h2 id="corrections-title">
              {t("Get the names right.", "把名字写对。")}
            </h2>
            <p>
              {t(
                <>
                  Tell Chat how to spell a name or select a word and choose
                  <strong> Find variants</strong>. Finch searches locally for
                  similar spellings and sounds in English and Mandarin. Chat
                  also looks for those variants when you ask about a name. Try
                  correcting the product name while leaving the office map
                  alone.
                </>,
                <>
                  在对话中告诉 Finch 正确的写法，或选中词语，点击{" "}
                  <strong>Find variants</strong>。Finch
                  会在本机查找拼写或读音相近的英文词和普通话同音词。提问时也会搜索名字的不同写法。试着把产品名改为「星途」，保留标有北极星的「星图」。
                </>,
              )}
            </p>
            <p>
              {t(
                <>
                  Review each match, apply your choices together or undo the
                  batch. Choose <strong>Remember this spelling</strong> to help
                  with future reviews in this library.
                </>,
                <>
                  逐条核对后，可以一次应用或撤销多处更正。选择
                  <strong>记住此拼写</strong>
                  ，以后在这个录音库里检查转写时就能用上。
                </>,
              )}
            </p>
            <a href={docs + "features.md#correct-a-transcript"}>
              {t("How corrections work", "了解转写纠错")}{" "}
              <ArrowUpRight size={16} />
            </a>
          </div>
          <CorrectionDemo locale={locale} />
        </section>
        <section id="features" aria-labelledby="features-title">
          <Examples locale={locale} />
        </section>
        <section className="highlights" aria-labelledby="more-title">
          <h2 id="more-title">{t("A few things to try", "还可以这样用")}</h2>
          <div className="highlights-grid">
            {highlights.map(([Icon, title, description]) => (
              <article key={title}>
                <span className="highlight-icon">
                  <Icon size={17} aria-hidden />
                </span>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="shortcuts" aria-labelledby="keys-title">
          <Shortcuts locale={locale} />
        </section>
        <section className="split" id="privacy">
          <div className="prose">
            <h2>
              {t("Your library, your models.", "录音存在本机，模型由你选择。")}
            </h2>
            <p>
              {t(
                "Finch stores recordings, transcripts, vocabulary, notes and chats on your computer. Recording, search, editing and speaker separation work offline.",
                "Finch 把录音、转写、词汇表、笔记和对话保存在你的电脑上。录音、搜索、编辑和区分说话人都可以离线完成。",
              )}
            </p>
            <a href={docs + "local-ollama.md"}>
              {t(
                "Run both models locally with Ollama",
                "用 Ollama 在本机运行两种模型",
              )}{" "}
              <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="prose">
            <p>
              {t(
                <>
                  <strong>Transcription</strong> sends audio to the speech model
                  you choose. For summaries and notes, your language model
                  receives the transcript, instructions and writing preferences.
                  Title suggestions use transcript excerpts.
                </>,
                <>
                  <strong>转写</strong>
                  会将音频发送给你选择的语音模型。生成摘要或笔记时，语言模型会收到转写、指令和写作偏好。生成标题建议只需发送转写片段。
                </>,
              )}
            </p>
            <p>
              {t(
                <>
                  <strong>Chat</strong> sends your question, source information
                  and relevant history to your language model. It can request
                  excerpts or review all allowed text in batches. Check the
                  destination beside Send.
                </>,
                <>
                  <strong>对话</strong>
                  会将问题、来源信息和相关历史消息发送给语言模型。模型可以请求查看片段，也可以分批查看允许范围内的全部文字。发送前可在发送按钮旁查看所用的模型。
                </>,
              )}
            </p>
            <p>
              {t(
                <>
                  <strong>Quick check</strong> finds likely errors on your
                  device and sends uncertain excerpts and suggested spellings to
                  your model for review. <strong>Full AI review</strong> can
                  send the entire transcript and matching vocabulary in batches.
                  Both exclude audio and notes.
                </>,
                <>
                  <strong>检查拼写</strong>时，Finch
                  会在本机找出疑似错误，把有歧义的片段和建议写法交给模型核对。要求
                  <strong>全文检查</strong>时，Finch
                  可能分批发送整篇转写和匹配的词条。两种方式都不会发送音频或笔记。
                </>,
              )}
            </p>
          </div>
        </section>
        <section className="split" id="download">
          <div>
            <h2>{t("Download Finch", "下载 Finch")}</h2>
            <p className="version">
              {t("Latest release", "最新版本")} {badge}
            </p>
          </div>
          <Downloads locale={locale} version={version} />
        </section>
        <section className="split" id="faq">
          <h2>{t("Frequently asked questions", "常见问题")}</h2>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <ChevronDown size={17} aria-hidden />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className="wrap">
        <p>
          {t("Finch by ", "Finch 出品方 ")}
          <a href="https://www.x21labs.com">x21labs</a>
          {" · "}
          <span className="inline-block">
            {t("Created by ", "作者 ")}
            <a href="https://github.com/cyborgoat">@cyborgoat</a>
          </span>
        </p>
        <div>
          <a href={docs + "README.md"}>{t("Docs", "使用文档")}</a>
          <a href={repository + "/releases"}>{t("Releases", "发布版本")}</a>
          <a href={repository}>{t("Source", "源代码")}</a>
          <a href={repository + "/issues"}>
            {t("Report an issue", "报告问题")}
          </a>
          <a href={repository + "/blob/main/LICENSE"}>
            {t("MIT License", "MIT 许可证")}
          </a>
        </div>
      </footer>
    </>
  )
}
