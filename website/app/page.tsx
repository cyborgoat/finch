import Image from "next/image"
import { IconBrandGithub } from "@tabler/icons-react"
import {
  ArrowUpRight,
  ChevronDown,
  Feather,
  FolderLock,
  MessageCircle,
  Mic,
  Scissors,
  UsersRound,
} from "lucide-react"
import { DownloadButton, Downloads } from "@/components/downloads"
import { Examples, HeroDemo } from "@/components/showcase"
import { repository } from "@/release"

const docs = repository + "/blob/main/docs/"
const highlights = [
  [
    Mic,
    "Record or import",
    "Capture your microphone and system sound, or drop in a WAV, MP3, M4A, WebM, OGG or FLAC file.",
  ],
  [
    Scissors,
    "Edit the audio",
    "Trim the start and end, remove long silences and save a new copy without losing the original.",
  ],
  [
    UsersRound,
    "Recognize your voice",
    "Save a short voice sample on your device so Finch can label your turns in future recordings.",
  ],
  [
    MessageCircle,
    "Pick up a chat",
    "Keep decisions and follow-ups in separate tabs. Finch remembers which chats were open for each recording. Reopen a closed tab from History.",
  ],
  [
    Feather,
    "Write with templates",
    "Turn one transcript into a follow-up email, a project update or study notes. Export each as Markdown.",
  ],
  [
    FolderLock,
    "Choose your models",
    "Pick a speech model for transcription and a language model for notes and chat. You can run both locally with Ollama.",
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
      Choose Minimize in the recorder. Drag the timer out of the way, pause
      for a break or choose Restore Finch to return to the full window.
      Stop and review lets you listen before saving.{" "}
      <a href={docs + "features.md#record-or-import"}>Recording guide</a>.
    </>,
  ],
  [
    "How do I transcribe my first recording?",
    <>
      Open Settings → Models → Speech model (ASR). Choose Setup guide for
      examples using Ollama, a hosted API or your own server. Save the
      profile, then choose Transcribe on a recording. For generated notes
      and Chat, add a Language model (LLM) profile.{" "}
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
      “What did June say about the import button?” Select a cited timestamp
      to hear her exact words. You can ask follow-up questions as you go,
      stop a reply or retry it.{" "}
      <a href={docs + "features.md#ask-about-a-recording"}>Learn about Chat</a>.
    </>,
  ],
  [
    "Can I change the theme or text size?",
    <>
      Under Settings → Appearance, choose Light, Dark or System. Adjust the
      spacing and reading size to suit your screen. Settings → Shortcuts
      lists the keys for your computer.{" "}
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
  const tag = process.env.FINCH_RELEASE_TAG
  const version = tag && /^v\d+\.\d+\.\d+$/.test(tag) ? tag : "v0.0.3"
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
      <header>
        <div className="wrap bar">
          <a className="brand" href="/">
            <Image src="/finch.svg" width={32} height={32} alt="" />
            Finch
          </a>
          <nav aria-label="Main">
            <a href="#features">Features</a>
            <a href="#privacy">Privacy</a>
            <a href="#faq">FAQ</a>
            <a
              className="github"
              href={repository}
              aria-label="Finch on GitHub"
            >
              <IconBrandGithub size={21} />
            </a>
            <DownloadButton compact />
          </nav>
        </div>
      </header>
      <main className="wrap" id="main">
        <section className="hero" aria-labelledby="headline">
          <div className="intro">
            <h1 id="headline">Turn conversations into clear notes.</h1>
            <p>
              Record a meeting, ask what each speaker said and jump back to
              the audio to check the answer.
            </p>
            <DownloadButton />
            <div className="availability">
              {badge} <span>Free and open source</span>
              <span>macOS and Windows</span>
            </div>
          </div>
          <HeroDemo />
        </section>
        <section id="features" aria-labelledby="features-title">
          <Examples />
        </section>
        <section className="highlights" aria-label="More features">
          {highlights.map(([Icon, title, description]) => (
            <article key={title}>
              <Icon size={21} aria-hidden />
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </section>
        <section className="split" id="privacy">
          <h2>A local library. Your choice of models.</h2>
          <div className="prose">
            <p>
              Finch stores recordings, transcripts, notes and chats on your
              computer. Recording, editing and speaker separation work offline.
            </p>
            <p>
              Transcription sends audio to your chosen speech model. Generating
              a note sends the transcript, instructions and writing preferences
              to your chosen language model.
            </p>
            <p>
              Check the destination beside Send in Chat. Sending immediately
              shares your question, the saved transcript, nonempty notes and
              relevant messages from that chat with your language model.
              Audio stays on your computer during chat. Review What Finch
              sends at the bottom of Settings → Models → Language model (LLM).
            </p>
            <a href={docs + "local-ollama.md"}>
              Keep both models on your computer <ArrowUpRight size={16} />
            </a>
          </div>
        </section>
        <section className="split" id="download">
          <div>
            <h2>Download Finch</h2>
            <p className="version">Latest release {badge}</p>
          </div>
          <Downloads />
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
