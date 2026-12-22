<div align="center">
<img src="public/finch.svg" alt="Finch" width="96" />

# Finch

Record, transcribe, and write notes on macOS and Windows.
</div>

Finch is a Tauri 2 desktop app. Your library lives on your computer. Record your microphone, system audio, or both, and mute either source while recording. You can also import an audio file. Listen, trim, and write Markdown notes offline.

[Website](https://finch.x21labs.com) · **[Download for Mac](https://github.com/x21labs/finch/releases/latest/download/Finch.dmg)** · **[Download for Windows](https://github.com/x21labs/finch/releases/latest)** · [Install guide](docs/quickstart.md#install-a-release)

Already using Finch? Open **Settings → About → Check for updates**. If you installed an earlier 0.0.2 build, [download 0.0.2 again](https://github.com/x21labs/finch/releases/tag/v0.0.2) to get the latest connection test and transcription improvements. The version number hasn't changed.

**Transcription sends audio to the speech API you choose.** AI notes send the transcript, template and relevant writing preferences to your language model. Chat sends the question, source metadata and recent history, then reads relevant excerpts from the allowed sources. Type `@` to reference saved notes. Full reviews can send all allowed material in batches. One action can make several API requests. Explicitly targeting a draft or selection also sends that text. Each connection is optional. Finch bundles CPU models for local speaker separation and an optional personal voiceprint. Speech recognition and text generation use only the APIs you configure.

**Working offline?** [Configure local transcription, notes and chat with Ollama](docs/local-ollama.md). You choose the address and model for each profile. After setup, both can run on this computer without an internet connection.

## Run from source

Install Node.js 22.12+ and stable Rust, then follow the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. Use macOS 14.2 or later with Xcode, or Windows 10/11 x64 with Visual Studio C++ Build Tools, the Windows SDK, and WebView2.

From the repository root, install dependencies once and launch Finch.

```sh
npm ci
npm run tauri dev
```

For subsequent launches, run `npm run tauri dev`. Tauri starts Vite on port 2001, prepares FFmpeg and opens the desktop window. Running `npm run dev` alone starts only Vite.

For a native bundle, run `npm run tauri build -- --bundles app` on macOS or `npm run tauri build -- --bundles nsis` on Windows. See [local packaging](docs/quickstart.md#build-and-test) and [publishing through GitHub Actions](docs/releases.md).

The React client lives in [src/](src/), the Rust core in [src-tauri/](src-tauri/) and the [product website](docs/website.md) in `website/`. See the [module map](docs/modules.md) for entry points.

## Use Finch

Choose **Settings → Storage** to [start fresh, migrate your library or open another one](docs/quickstart.md#choose-a-data-folder). Each library has its own recordings, transcripts, notes, chats and model profiles.

1. Choose **Record** or **Import**. While recording, choose **Minimize** to [keep a floating timer above other apps](docs/features.md#record-or-import). Stop to review the audio, then select **Save** to keep it local.
2. Open **Settings → Speech models** and select **Setup guide**. Choose a local or hosted service. Enter the base URL, model ID and any required API key, then choose **Save & use**.
3. Choose **Transcribe** on a recording, or **Save & transcribe** for new audio. Fast mode previews text while Finch identifies speakers locally. An ≈ marks estimated timing. Check these boundaries against the audio before quoting a speaker.
4. Open **Notes → New note** to write a blank note, generate an AI summary or choose a template. Set up **Settings → Language models** for AI notes. Use one of eight built-in templates or [create your own](docs/features.md#make-a-template).
5. [Annotate moments](docs/features.md#annotate-a-recording) in the transcript. Open **Chat** alongside Transcript or Notes to [review AI edits](docs/features.md#review-ai-edits) or [ask about the recording](docs/features.md#ask-about-a-recording). Check the model destination before sending. Select a timestamp to hear the original audio or open a cited note. Use [tabs and History](docs/features.md#manage-chat-tabs) to return to a conversation.

Transcription has its own profile. AI notes and Chat share the active language model. See [OpenRouter and local Ollama setup](docs/quickstart.md#connect-a-speech-api) for the exact base URLs and model IDs.

## Processing a meeting

**Fast** starts returning text in recording order while the bundled models identify speakers. **Precise** waits for local speaker turns and sends each separately when separation is enabled. You can change the mode per speech profile. [Compare modes, progress and retries](docs/long-audio.md).

A 30-minute loop of a public four-speaker clip took about 42 seconds in a local Fast run on an M5 Pro with Ollama. The [benchmark](docs/performance.md) explains the test conditions and how to repeat it. Real meeting lengths, speaker overlap, server load and model choice affect results.

## Documentation

[All guides](docs/README.md) · [Recording and keyboard shortcuts](docs/features.md) · [Speaker setup](docs/diarization.md) · [Voiceprint](docs/voiceprint-profiles.md) · [Architecture](docs/architecture.md) · [License](LICENSE)
