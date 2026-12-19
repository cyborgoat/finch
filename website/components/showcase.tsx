"use client"

import Image from "next/image"
import * as Tabs from "@radix-ui/react-tabs"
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

export function HeroDemo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = ref.current!
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const pause = () => {
      if (motion.matches) video.pause()
    }
    if (!motion.matches) void video.play().catch(() => {})
    motion.addEventListener("change", pause)
    return () => motion.removeEventListener("change", pause)
  }, [])
  return (
    <figure className="stage">
      <video
        ref={ref}
        muted
        loop
        playsInline
        preload="none"
        poster="/demo/transcript.webp"
        width={1520}
        height={1096}
        src="/demo/finch.mp4"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        aria-label="Finch follows a design review transcript, shows the team’s notes and previews June’s original words from a Chat answer."
      />
      <button
        type="button"
        className="toggle"
        aria-label={playing ? "Pause demo" : "Play demo"}
        onClick={() => {
          const video = ref.current!
          if (video.paused) void video.play().catch(() => {})
          else video.pause()
        }}
      >
        {playing ? (
          <Pause size={14} fill="currentColor" />
        ) : (
          <Play size={14} fill="currentColor" />
        )}
      </button>
    </figure>
  )
}

const steps = [
  {
    id: "record",
    label: "Record",
    icon: AudioLines,
    title: "Capture both sides of a call.",
    body: "Record your microphone and system audio together. Minimize Finch to keep a timer above other apps. Pause, resume or stop to review the recording.",
    alt: "Finch’s recording timer, microphone levels and pause control",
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
    body: "Ask about the saved transcript and notes for this recording. Select a timestamp to hear the original audio or open a cited note to check the details.",
    alt: "The Welcome screen tab sits beside Decisions and Next steps. Chat cites June at 00:18 and a follow-up note confirming she’ll move Import next to Record and share a mockup by Thursday.",
  },
]

export function Examples() {
  return (
    <Tabs.Root defaultValue="record" className="examples">
      <div className="section-head">
        <h2 id="features-title">How Finch works</h2>
        <Tabs.List aria-label="Explore Finch">
          {steps.map(({ id, label, icon: Icon }) => (
            <Tabs.Trigger key={id} value={id}>
              <Icon size={16} aria-hidden />
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </div>
      {steps.map(({ id, title, body, alt }) => (
        <Tabs.Content key={id} value={id}>
          <div className="example-copy">
            <h3>{title}</h3>
            <p>{body}</p>
            {id === "record" && (
              <Image
                src="/demo/timer.webp"
                width={260}
                height={48}
                className="mt-5 h-auto max-w-full"
                alt="Floating timer with Pause, Stop and review, and Restore Finch controls"
              />
            )}
          </div>
          <div className="example-screen">
            <Image
              src={"/demo/" + id + ".webp"}
              width={1520}
              height={1096}
              alt={alt}
            />
          </div>
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}
