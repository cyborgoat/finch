Finch 0.0.1 is the first desktop release. Record microphone and system audio, import audio files, trim recordings, and keep multiple Markdown notes per recording. Use local speaker separation, switch between transcripts and notes during playback, and generate summaries with a model you choose.

## Choose your download

| System | Download |
| --- | --- |
| macOS 14.2 or later, Apple Silicon | `Finch-0.0.1-macos-arm64.zip` |
| macOS 14.2 or later, Intel | `Finch-0.0.1-macos-x64.zip` |
| Windows 10 or 11, x64 | `Finch-0.0.1-windows-x64-setup.exe` |

On macOS, unzip the archive and move Finch to Applications. On Windows, run the installer. The Mac bundles are ad hoc signed and unnotarized. The Windows installer is unsigned. Your system may warn you or block launch. Check [installation and SHA-256 verification](https://github.com/cyborgoat/finch/blob/v0.0.1/docs/quickstart.md#install-a-release) before opening.

Recording and manual notes work without an account. Transcription sends audio to your selected speech endpoint. Generated notes send transcript text and writing preferences to your selected AI endpoint. [Set up Ollama](https://github.com/cyborgoat/finch/blob/v0.0.1/docs/local-ollama.md) to run both locally.

Each download includes FFmpeg 9.1 for audio processing. The matching source archive and LGPL license are attached for developers. You only need the download for your system.
