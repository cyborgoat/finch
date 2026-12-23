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

type Clip = "finch" | "record" | "chat"

function demoAsset(file: string) {
  return `/demo/${file}?v=${process.env.FINCH_DEMO_REVISION}`
}

function DemoVideo({ clip, label }: { clip: Clip; label: string }) {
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
        aria-label={playing ? "Pause demo" : "Play demo"}
        onClick={() => {
          const video = ref.current!
          if (video.paused) void video.play().catch(() => {})
          else video.pause()
        }}
      >
        {!hero && <span>{playing ? "Pause" : "Play demo"}</span>}
        {playing ? (
          <Pause size={14} fill="currentColor" />
        ) : (
          <Play size={14} fill="currentColor" />
        )}
      </Button>
    </figure>
  )
}

export function HeroDemo() {
  return (
    <DemoVideo
      clip="finch"
      label="See a Chat answer about June’s comments, play the cited transcript segment, review the notes and use the floating recorder."
    />
  )
}

const steps = [
  {
    id: "library",
    icon: Search,
    title: "Search across meetings",
    body: "Search titles, transcripts, notes and side notes on your computer. Open an excerpt to see it in context, then click a timestamp to hear what was said.",
    alt: "A library search for Import with results in two recordings and matching lines highlighted in the transcript.",
  },
  {
    id: "record",
    icon: AudioLines,
    title: "Record or import audio",
    body: "Import an audio file or record your mic and system audio together. Each has its own meter and a warning after 15 seconds of silence. Minimize to a floating timer.",
    alt: "Minimize the recorder, pause and resume from the timer above the meeting agenda, then restore Finch.",
  },
  {
    id: "transcript",
    icon: TextAlignStart,
    title: "Follow the transcript",
    body: "Click a timestamp to replay a line. After transcription, generate a summary, check spelling or ask Finch a question. Find Transcribe again under More actions.",
    alt: "A transcript with speaker names, timestamps and options to generate a summary, check spelling and ask Finch",
  },
  {
    id: "speakers",
    icon: UsersRound,
    title: "Identify each speaker",
    body: "Finch separates speakers on your computer. Click a name to rename that speaker or filter by voice. Save a local voice sample so Finch can recognize you next time.",
    alt: "Transcript filtered to show only Theo’s contributions",
  },
  {
    id: "notes",
    icon: Feather,
    title: "Turn a meeting into notes",
    body: "Generate a summary from Notes, choose a template or write your own. Ask Chat to improve a draft, shorten it or extract tasks. Export the result as Markdown.",
    alt: "Three notes in Finch’s grid for one design review",
  },
  {
    id: "chat",
    icon: MessageCircle,
    title: "Check an answer against the audio",
    body: "Ask “What did June say about Import?” Hover over a citation to preview her words, then click the timestamp to listen. Reopen the conversation later from History.",
    alt: "Reopen the Welcome screen chat, preview June’s reply and play the transcript from 00:18.",
  },
]

export function Examples() {
  return (
    <>
      <h2 id="features-title">Inside Finch</h2>
      <Tabs
        defaultValue="library"
        className="example-layout"
        orientation="vertical"
      >
        <TabsList aria-label="Explore Finch" className="example-list">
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
                <DemoVideo clip={id} label={alt} />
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
