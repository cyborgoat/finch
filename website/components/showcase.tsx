"use client"

import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { useEffect, useRef, useState } from "react"
import {
  AudioLines,
  Feather,
  MessageCircle,
  Pause,
  Search,
  Play,
  TextAlignStart,
  UsersRound,
} from "lucide-react"

import { translate, type Localized } from "@/lib/i18n"

type Clip = "finch" | "record" | "chat"

function demoAsset(file: string) {
  return `/demo/${file}?v=${process.env.FINCH_DEMO_REVISION}`
}

function DemoVideo({
  clip,
  label,
  locale,
}: Localized & { clip: Clip; label: string }) {
  const t = translate(locale)
  const hero = clip === "finch"
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = ref.current!
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const pause = () => {
      if (motion.matches) video.pause()
    }
    // Only the overview starts automatically. Respect a manual pause on return.
    let started = false
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause()
      else if (hero && !started && !motion.matches) {
        started = true
        void video.play().catch(() => {})
      }
    })
    observer.observe(video)
    motion.addEventListener("change", pause)
    return () => {
      observer.disconnect()
      motion.removeEventListener("change", pause)
    }
  }, [hero])
  return (
    <figure className={hero ? "stage" : "walkthrough"}>
      <video
        ref={ref}
        muted
        loop={hero}
        playsInline
        preload="none"
        poster={demoAsset(`${clip}.webp`)}
        width={1520}
        height={1096}
        src={demoAsset(`${clip}.mp4`)}
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        aria-label={label}
      />
      <Button
        type="button"
        variant="media"
        size={hero ? "icon" : "sm"}
        className="toggle"
        aria-label={
          playing ? t("Pause demo", "暂停演示") : t("Play demo", "播放演示")
        }
        onClick={() => {
          const video = ref.current!
          if (video.paused) void video.play().catch(() => {})
          else video.pause()
        }}
      >
        {!hero && (
          <span>
            {playing ? t("Pause", "暂停") : t("Play demo", "播放演示")}
          </span>
        )}
        {playing ? (
          <Pause size={14} fill="currentColor" />
        ) : (
          <Play size={14} fill="currentColor" />
        )}
      </Button>
    </figure>
  )
}

export function HeroDemo({ locale }: Localized) {
  const t = translate(locale)
  return (
    <DemoVideo
      clip="finch"
      locale={locale}
      label={t(
        "See a Chat answer about June’s comments, play the cited transcript segment, review the notes and use the floating recorder.",
        "查看对话中关于 June 发言的回答，回听引用的片段，阅读笔记并使用悬浮计时器。",
      )}
    />
  )
}

export function Examples({ locale }: Localized) {
  const t = translate(locale)
  const steps = [
    {
      id: "library",
      icon: Search,
      title: t("Search across meetings", "搜索多场会议"),
      body: t(
        "Search titles, transcripts, notes and side notes on your computer. Open an excerpt to see it in context, then click a timestamp to hear what was said.",
        "在本机搜索标题、转写、笔记和旁注。打开匹配片段查看上下文，点击时间戳回听原话。",
      ),
      alt: t(
        "A library search for Import with results in two recordings and matching lines highlighted in the transcript.",
        "搜索 Import 后，录音库显示两条录音，转写中高亮标出匹配的内容。",
      ),
    },
    {
      id: "record",
      icon: AudioLines,
      title: t("Record or import audio", "录音或导入音频"),
      body: t(
        "Import an audio file or record your mic and system audio together. Each has its own meter and a warning after 15 seconds of silence. Minimize to a floating timer.",
        "导入音频文件，或同时录制麦克风和系统声音。每个音源都有独立的电平表，静音持续 15 秒时会提醒你。录音时可以最小化为悬浮计时器。",
      ),
      alt: t(
        "Minimize the recorder, pause and resume from the timer above the meeting agenda, then restore Finch.",
        "将录音窗口最小化，在会议议程上方的悬浮计时器中暂停、继续录音，再还原 Finch。",
      ),
    },
    {
      id: "transcript",
      icon: TextAlignStart,
      title: t("Follow the transcript", "边听边读转写"),
      body: t(
        "Click a timestamp to replay a line. After transcription, generate a summary, check spelling or ask Finch a question. Find Transcribe again under More actions.",
        "点击时间戳重听一句话。转写完成后，可以生成摘要、检查拼写或向 Finch 提问。在「更多操作」里可以重新转写。",
      ),
      alt: t(
        "A transcript with speaker names, timestamps and options to generate a summary, check spelling and ask Finch",
        "转写中显示说话人、时间戳，以及生成摘要、检查拼写和提问的选项。",
      ),
    },
    {
      id: "speakers",
      icon: UsersRound,
      title: t("Identify each speaker", "区分说话人"),
      body: t(
        "Finch separates speakers on your computer. Click a name to rename that speaker or filter by voice. Save a local voice sample so Finch can recognize you next time.",
        "Finch 在本机区分不同的声音。点击姓名可以重命名，也可以按说话人筛选。录入个人声纹后，Finch 下次就能尝试认出你的声音。",
      ),
      alt: t(
        "Transcript filtered to show only Theo’s contributions",
        "按说话人筛选后，仅显示 Theo 的发言。",
      ),
    },
    {
      id: "notes",
      icon: Feather,
      title: t("Turn a meeting into notes", "整理会议笔记"),
      body: t(
        "Generate a summary from Notes, choose a template or write your own. Ask Chat to improve a draft, shorten it or extract tasks. Export the result as Markdown.",
        "在「笔记」中生成摘要、选择模板或自己撰写。让 Finch 帮你润色、精简草稿或提取待办事项，再导出为 Markdown。",
      ),
      alt: t(
        "Three notes in Finch’s grid for one design review",
        "同一场设计评审会的三篇笔记。",
      ),
    },
    {
      id: "chat",
      icon: MessageCircle,
      title: t("Check an answer against the audio", "回听原声，核对回答"),
      body: t(
        "Ask “What did June say about Import?” Hover over a citation to preview her words, then click the timestamp to listen. Reopen the conversation later from History.",
        "试着问「June 对导入功能说了什么？」把鼠标移到引用上预览原话，点击时间戳回听。之后可从「历史」中重新打开对话。",
      ),
      alt: t(
        "Reopen the Welcome screen chat, preview June’s reply and play the transcript from 00:18.",
        "重新打开关于欢迎页的对话，预览 June 的发言，从 00:18 开始播放。",
      ),
    },
  ]
  return (
    <>
      <h2 id="features-title">{t("Inside Finch", "Finch 功能一览")}</h2>
      <Tabs
        defaultValue="library"
        className="example-layout"
        orientation="vertical"
      >
        <TabsList
          aria-label={t("Explore Finch", "探索 Finch 功能")}
          className="example-list"
        >
          {steps.map(({ id, title, body, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="example-choice">
              <Icon aria-hidden size={19} />
              <span>
                <span className="example-title">{title}</span>
                <span className="example-description">
                  <span>{body}</span>
                </span>
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="example-screen">
          {steps.map(({ id, alt }) => (
            <TabsContent key={id} value={id}>
              {id === "record" || id === "chat" ? (
                <DemoVideo locale={locale} clip={id} label={alt} />
              ) : (
                <Image
                  src={demoAsset(`${id}.webp`)}
                  width={1520}
                  height={1096}
                  alt={alt}
                />
              )}
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </>
  )
}
