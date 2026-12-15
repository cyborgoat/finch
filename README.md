<div align="center">
<img src="frontend/public/finch.svg" alt="Finch" width="96" />

# Finch

Record, transcribe, and write notes on macOS and Windows.
</div>

Finch is a Tauri 2 desktop app. Your library lives on your computer. Record from the microphone, include system audio for a meeting, or import an audio file. Listen, trim, and write Markdown notes offline.

**Transcription sends audio to the speech API you choose.** Generating a note sends transcript text and relevant writing preferences to your language model API. Each connection is optional. Finch bundles CPU models for local speaker separation and an optional personal voiceprint. Speech recognition and text generation use only the APIs you configure.

## Run from source

Install Node.js 22.12+ and stable Rust, then follow the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. Use macOS 14.2 or later with Xcode, or Windows 10/11 x64 with Visual Studio C++ Build Tools, the Windows SDK, and WebView2.

```sh
cd frontend
npm ci
npm run desktop
```

For a native bundle, run `npm run package -- --bundles app` on macOS or `npm run package -- --bundles nsis` on Windows. See [build and release notes](docs/quickstart.md) before distribution.

## Use Finch

1. Choose **Record** or **Import**. Select **Save** to keep the recording local.
2. Open **Settings → Transcription** and click **Add profile**. Give the profile a name, enter the base URL, model ID, and API key, then choose **Save & use**.
3. Choose **Transcribe** on a recording, or **Save & transcribe** for new audio. Local speaker separation is on by default. Finch sends a separate request per speaker turn. You can disable this in **Settings → Speakers**.
4. Open **Notes** to write a blank note. Create a profile in **Settings → AI model** to generate summaries, action items, decisions, or follow-up emails.

Use **Add profile** to add more endpoints or models. Transcription and AI notes each remember their own active profile. [Manage API profiles](docs/quickstart.md#manage-api-profiles)

Use ⌘ on Mac or Ctrl on Windows with N to record, O to import, F to search, comma for preferences, and S to save a note. Space toggles playback and the arrow keys skip 15 seconds when focus is outside controls.

[Speaker setup](docs/diarization.md) · [User guide](docs/features.md) · [Architecture](docs/architecture.md) · [License](LICENSE)
