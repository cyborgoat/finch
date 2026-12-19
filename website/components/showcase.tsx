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
    id: "record",
    label: "Record",
    icon: AudioLines,
    title: "Capture both sides of a call.",
    body: "Record your microphone and system audio together. Minimize Finch to keep a timer above other apps. Pause, resume or stop to review the recording.",
    alt: "Minimize the recorder, pause and resume from the timer above the meeting agenda, then restore Finch.",
  },
  {
    id: "transcript",
    label: "Transcribe",
    icon: TextAlignStart,
    title: "Jump back to the exact words.",
    body: "Follow the highlighted transcript as the audio plays. Click a timestamp to hear a line again, or drag the waveform to skip ahead.",
    alt: "A timestamped transcript highlighting June’s comment during playback",
  },
  {
    id: "speakers",
    label: "Speakers",
    icon: UsersRound,
    title: "Find what one person said.",
    body: "Finch separates speakers on your computer. Give each voice a name, then select a speaker to see just their part of the conversation.",
    alt: "Transcript filtered to show only Theo’s contributions",
  },
  {
    id: "notes",
    label: "Notes",
    icon: Feather,
    title: "One recording, as many notes as you need.",
    body: "Save your own notes, a summary and a task list alongside one recording. Choose a built-in template or write your own instructions.",
    alt: "Three notes in Finch’s grid for one design review",
  },
  {
    id: "chat",
    label: "Chat",
    icon: MessageCircle,
    title: "“What did June say about Import?”",
    body: "Open a saved chat from History. Hover over a citation to preview June’s words, then select the timestamp to hear them in the recording.",
    alt: "Reopen the Welcome screen chat, preview June’s reply and play the transcript from 00:18.",
  },
]

export function Examples() {
  return (
    <Tabs defaultValue="record" className="examples">
      <div className="section-head">
        <h2 id="features-title">How Finch works</h2>
        <TabsList aria-label="Explore Finch" className="max-sm:w-full">
          {steps.map(({ id, label, icon: Icon }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="max-sm:px-1 max-sm:text-[clamp(0.72rem,3.3vw,0.88rem)]"
            >
              <Icon className="max-sm:hidden" aria-hidden />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {steps.map(({ id, title, body, alt }) => (
        <TabsContent key={id} value={id} className="example-panel">
          <div className="example-copy">
            <h3>{title}</h3>
            <p>{body}</p>
            {id === "record" && (
              <Image
                src={demoAsset("timer.webp")}
                width={260}
                height={48}
                className="mt-5 h-auto max-w-full"
                alt="Floating timer with Pause, Stop and review, and Restore Finch controls"
              />
            )}
          </div>
          <div className="example-screen">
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
          </div>
        </TabsContent>
      ))}
    </Tabs>
  )
}
