import Image from "next/image"
import { IconBrandGithub } from "@tabler/icons-react"
import {
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  Feather,
  FolderLock,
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
    AudioLines,
    "Follow the conversation",
    "Switch between the transcript and notes without interrupting playback. Collapse the player to make room to write.",
  ],
  [
    Feather,
    "Write with templates",
    "Turn one transcript into a follow-up email, a project update or study notes. Export each as Markdown.",
  ],
  [
    FolderLock,
    "Choose your models",
    "Use different providers for speech and writing, or run both locally with Ollama.",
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
      offline. For offline transcription and generated notes,{" "}
      <a href={docs + "local-ollama.md"}>set up local models with Ollama</a>.
    </>,
  ],
  [
    "How do I transcribe my first recording?",
    <>
      In Settings → Models → Transcription, add a speech profile. Save the
      recording and choose Transcribe. To generate notes, add an AI model and
      select Notes → New note.{" "}
      <a href={docs + "quickstart.md#manage-api-profiles"}>
        See the setup guide
      </a>
      .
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
  const version = tag && /^v\d+\.\d+\.\d+$/.test(tag) ? tag : "v0.0.1"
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
              Record meetings, follow each speaker and turn the transcript into
              summaries and action items.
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
              Finch saves your library on your computer. Recording, editing and
              identifying speakers all happen there.
            </p>
            <p>
              When you transcribe, Finch sends audio to your chosen speech
              model. When you generate a note, it sends the transcript,
              instructions and writing preferences to your chosen AI model. You
              can review the destination before sending.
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
