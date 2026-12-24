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

const docs = repository + "/blob/main/docs/"
const highlights = [
  [
    ListChecks,
    "Find the next steps",
    "Ask Chat for action items or a meeting summary. Follow the citations back to the conversation to check who promised what.",
  ],
  [
    Pin,
    "Keep a project close",
    "Pin recordings and filter by transcript, notes or processing status. Scan previews, durations and note counts. Under Rename, review an AI title before saving it.",
  ],
  [
    Gauge,
    "Pick up where you left off",
    "Finch remembers your place in each recording and your preferred speed. Search a transcript to see matches on the waveform. Turn on Include variants to find similar spellings and sounds.",
  ],
  [
    TextCursorInput,
    "Work with a single sentence",
    "Select words to correct them, copy them with a timestamp or ask Finch to explain or translate the passage. Show original reveals the wording before your first edit.",
  ],
  [
    StickyNote,
    "Collect follow-ups as you listen",
    "Attach a side note to a line. Ask Chat to turn several annotations into a recap with citations or list the questions you still need to answer.",
  ],
  [
    Scissors,
    "Make a shorter copy",
    "Trim the start and end or remove long silences. Choose Save as new to keep the original recording, transcript and notes intact.",
  ],
] as const

const questions = [
  [
    "Is Finch free?",
    "Yes. Finch is open source under the MIT license. You can record and write notes without an account. A model provider you choose may charge for usage.",
  ],
  [
    "Can I use Finch offline?",
    <>
      Recording, playback, editing, speaker separation and manual notes work
      offline. For offline transcription, generated notes and chat,{" "}
      <a href={docs + "local-ollama.md"}>set up local models with Ollama</a>.
    </>,
  ],
  [
    "How do I keep recording while I work?",
    <>
      Choose Minimize in the recorder. Drag the timer out of the way, pause for
      a break or choose Restore Finch to return to the full window. Stop and
      review lets you listen before saving.{" "}
      <a href={docs + "features.md#record-or-import"}>Recording guide</a>.
    </>,
  ],
  [
    "How do I transcribe my first recording?",
    <>
      Open Settings → Speech models. Choose Setup guide for examples using
      Ollama, a hosted API or your own server. Save the profile, then choose
      Transcribe on a recording. For generated notes and Chat, add a profile
      under Settings → Language models. Once setup is complete, close Settings
      to continue your task.{" "}
      <a href={docs + "quickstart.md#manage-api-profiles"}>
        See the setup guide
      </a>
      .
    </>,
  ],
  [
    "Can I ask what one person said about a topic?",
    <>
      Yes. Give the speaker a name in the transcript, then open Chat and ask
      “What did June say about the import button?” Select a cited timestamp to
      hear her exact words. You can ask follow-up questions as you go, stop a
      reply or retry it.{" "}
      <a href={docs + "features.md#ask-about-a-recording"}>Learn about Chat</a>.
    </>,
  ],
  [
    "Will Finch change my transcript automatically?",
    <>
      No. Select a word and choose Find variants for an offline search, or use
      Check spelling to review likely errors. Finch leaves uncertain matches
      unchecked. Review them before applying any edits. You can use the pencil
      to make a manual correction offline.{" "}
      <a href={docs + "features.md#correct-a-transcript"}>
        See the correction guide
      </a>
      .
    </>,
  ],
  [
    "Can I change the theme or text size?",
    <>
      Under Settings → Appearance, choose Light, Dark or System. Adjust the
      spacing and reading size to suit your screen. Settings → Shortcuts lists
      the keys for your computer.{" "}
      <a href={docs + "features.md#keyboard-shortcuts"}>See shortcuts</a>.
    </>,
  ],
  [
    "Which languages does Finch support?",
    "The interface is available in English and Chinese. For transcription, select English, Chinese or automatic language detection. Other spoken languages depend on the speech model you choose.",
  ],
  [
    "Why do I see a warning when installing Finch?",
    "The Mac app is ad hoc signed and hasn’t been notarized by Apple. The Windows installer is unsigned. Your system may warn you or block installation. Only download Finch from this site or the official x21labs GitHub release.",
  ],
] as const

export default function Home() {
  const version = releaseTag()
  const badge = (
    <a className="badge" href={repository + "/releases/tag/" + version}>
      {version}
    </a>
  )
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <aside
        aria-label="Installation notice"
        className="border-b border-amber-200 bg-amber-50 text-amber-950"
      >
        <div className="wrap flex justify-center gap-2 py-2.5 text-sm">
          <TriangleAlert size={15} aria-hidden className="mt-0.5" />
          <p>
            <strong className="font-semibold">
              Finch is under development.
            </strong>{" "}
            The Mac app isn’t notarized and the Windows installer is unsigned.{" "}
            <a
              className="whitespace-nowrap font-medium underline underline-offset-3"
              href={docs + "quickstart.md#install-a-release"}
            >
              Installation guide
            </a>
          </p>
        </div>
      </aside>
      <header>
        <div className="wrap bar">
          <a className="brand" href="/">
            <Image src="/finch.svg" width={32} height={32} alt="" />
            Finch
          </a>
          <MainNavigation version={version} />
        </div>
      </header>
      <main className="wrap" id="main">
        <section className="hero" aria-labelledby="headline">
          <div className="intro">
            <p className="kicker">Meeting notes for macOS and Windows</p>
            <h1 id="headline">
              Your meetings.
              <br /> <span>In writing.</span>
            </h1>
            <p className="description">
              Record a conversation, search the transcript and ask Finch what
              the team decided. Jump back to the audio to hear the exact words.
            </p>
            <DownloadButton version={version} />
            <div className="availability">
              {badge} <span>Free and open source</span>
            </div>
          </div>
          <HeroDemo />
        </section>
        <section
          className="split corrections"
          id="corrections"
          aria-labelledby="corrections-title"
        >
          <div className="prose">
            <h2 id="corrections-title">Get the names right.</h2>
            <p>
              Tell Chat how to spell a name or select a word and choose
              <strong> Find variants</strong>. Finch searches locally for
              similar spellings and sounds in English and Mandarin. Chat
              also looks for those variants when you ask about a name.
              Try correcting the product name while leaving the office map alone.
            </p>
            <p>
              Review each match, apply your choices together or undo the batch.
              Choose <strong>Remember this spelling</strong> to help with future
              reviews in this library.
            </p>
            <a href={docs + "features.md#correct-a-transcript"}>
              How corrections work <ArrowUpRight size={16} />
            </a>
          </div>
          <CorrectionDemo />
        </section>
        <section id="features" aria-labelledby="features-title">
          <Examples />
        </section>
        <section className="highlights" aria-labelledby="more-title">
          <h2 id="more-title">A few things to try</h2>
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
          <Shortcuts />
        </section>
        <section className="split" id="privacy">
          <div className="prose">
            <h2>Your library, your models.</h2>
            <p>
              Finch stores recordings, transcripts, vocabulary, notes and chats
              on your computer. Recording, search, editing and speaker
              separation work offline.
            </p>
            <a href={docs + "local-ollama.md"}>
              Run both models locally with Ollama <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="prose">
            <p>
              <strong>Transcription</strong> sends audio to the speech model you
              choose. For summaries and notes, your language model receives the
              transcript, instructions and writing preferences. Title
              suggestions use transcript excerpts.
            </p>
            <p>
              <strong>Chat</strong> sends your question, source information and
              relevant history to your language model. It can request excerpts
              or review all allowed text in batches. Check the destination
              beside Send.
            </p>
            <p>
              <strong>Quick check</strong> finds likely errors on your device
              and sends uncertain excerpts and suggested spellings to your
              model for review. <strong>Full AI review</strong> can send the
              entire transcript and matching vocabulary in batches. Both
              exclude audio and notes.
            </p>
          </div>
        </section>
        <section className="split" id="download">
          <div>
            <h2>Download Finch</h2>
            <p className="version">Latest release {badge}</p>
          </div>
          <Downloads version={version} />
        </section>
        <section className="split" id="faq">
          <h2>Frequently asked questions</h2>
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
          Finch by <a href="https://www.x21labs.com">x21labs</a>
          {" · "}
          <span className="inline-block">
            Created by <a href="https://github.com/cyborgoat">@cyborgoat</a>
          </span>
        </p>
        <div>
          <a href={docs + "README.md"}>Docs</a>
          <a href={repository + "/releases"}>Releases</a>
          <a href={repository}>Source</a>
          <a href={repository + "/issues"}>Report an issue</a>
          <a href={repository + "/blob/main/LICENSE"}>MIT License</a>
        </div>
      </footer>
    </>
  )
}
