<div align="center">
<img src="frontend/public/finch.svg" alt="Finch" width="96" />

# Finch

Record, transcribe, and write notes on macOS and Windows.
</div>

Finch is a Tauri 2 desktop app. Your library lives on your computer. Record from the microphone, include system audio for a meeting, or import an audio file. Listen, trim, and write Markdown notes offline.

**[Download Finch for macOS and Windows](https://github.com/cyborgoat/finch/releases/latest)** · [Installation and checksum verification](docs/quickstart.md#install-a-release)

Choose the Apple Silicon or Intel ZIP for macOS 14.2+, or the x64 installer for Windows 10/11. The Mac apps are ad hoc signed and unnotarized. The Windows installer is unsigned.

**Transcription sends audio to the speech API you choose.** Generating a note sends transcript text and relevant writing preferences to your language model API. Each connection is optional. Finch bundles CPU models for local speaker separation and an optional personal voiceprint. Speech recognition and text generation use only the APIs you configure.

**Working offline?** [Configure local transcription and AI notes with Ollama](docs/local-ollama.md). You choose the address and model for each profile. After setup, both can run on this computer without an internet connection.

## Run from source

Install Node.js 22.12+ and stable Rust, then follow the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. Use macOS 14.2 or later with Xcode, or Windows 10/11 x64 with Visual Studio C++ Build Tools, the Windows SDK, and WebView2.

```sh
cd frontend
npm ci
npm run desktop
```

After installing dependencies in `frontend`, you can run `npm run desktop` from either the repository root or `frontend`.

For a native bundle, run `npm run package -- --bundles app` on macOS or `npm run package -- --bundles nsis` on Windows from `frontend`. See [local packaging](docs/quickstart.md#build-and-test) and [publishing through GitHub Actions](docs/releases.md).

## Use Finch

1. Choose **Record** or **Import**. Select **Save** to keep the recording local.
2. Open **Settings → Models → Transcription** and click **Add profile**. Give the profile a name, enter the base URL, model ID, and API key, then choose **Save & use**.
3. Choose **Transcribe** on a recording, or **Save & transcribe** for new audio. Fast mode previews text while Finch identifies speakers locally. An ≈ marks estimated timing. Check these boundaries against the audio before quoting a speaker.
4. Open **Notes → New note** to write a blank note, generate an AI summary or choose a template. Set up **Settings → Models → AI model** for AI notes. Use one of eight built-in templates or [create your own](docs/features.md#make-a-template).

Save multiple profiles and switch speech recognition and AI notes independently. See [OpenRouter and local Ollama setup](docs/quickstart.md#connect-a-speech-api) for the exact base URLs and model IDs.

## Processing a meeting

**Fast** starts returning text in recording order while the bundled models identify speakers. **Precise** waits for local speaker turns and sends each separately when separation is enabled. You can change the mode per speech profile. [Compare modes, progress and retries](docs/long-audio.md).

A 30-minute loop of a public four-speaker clip took about 42 seconds in a local Fast run on an M5 Pro with Ollama. The [benchmark](docs/performance.md) explains the test conditions and how to repeat it. Real meeting lengths, speaker overlap, server load and model choice affect results.

## Documentation

[All guides](docs/README.md) · [Recording and keyboard shortcuts](docs/features.md) · [Speaker setup](docs/diarization.md) · [Voiceprint](docs/voiceprint-profiles.md) · [Architecture](docs/architecture.md) · [License](LICENSE)
