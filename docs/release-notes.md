Finch 0.0.11 adds local speaker recognition for multiple people, vocabulary hints and a way to retry one transcript segment. The desktop now uses black and white in both themes, with green for the Finch logo and audio waveform.

## Name and recognize speakers

- Select **Speaker 1** beside a timestamp, enter a name and choose **Save**. Give another speaker the same name to group their turns automatically. **Undo** reverses the last change for ten seconds. Numbered labels stay in English in both interface languages.
- Open **Settings → Speakers → Add voice** to record a sample, or choose **Save voiceprint** from the waveform editor or a transcript turn. Preview and adjust a 4–30 second selection containing one person speaking clearly. Enroll other people only with their permission.
- Voiceprints stay in the current library on this device. Finch automatically names confident matches in future transcriptions. For an existing transcript, choose **Speakers → Identify saved voices** and review the suggestions before applying them.

## Improve a transcript

- Import a TXT, CSV or TSV file in **Settings → Vocabulary**. Each speech profile can send up to 20 selected terms within a 200-token budget. Language models can use matching terms for notes and summaries. Both options are off by default.
- Choose **⋯ → Transcribe this segment** to send just that clip to a saved speech model. Compare the result, edit it if needed, then apply or discard it. Your active model stays the same.

[Saved voices](https://github.com/x21labs/finch/blob/v0.0.11/docs/voiceprint-profiles.md) · [Transcript corrections](https://github.com/x21labs/finch/blob/v0.0.11/docs/features.md#correct-a-transcript) · [简体中文指南](https://github.com/x21labs/finch/blob/v0.0.11/docs/zh-CN/README.md)

## Before updating

**Back up your library and finish pending work first.** Finch no longer upgrades older chat databases or imports single-model settings. You may need to start a fresh library, recreate model profiles or re-enter API keys. If you used a shared personal voiceprint, enroll your voice again in each library. Earlier Chat citations may become unavailable, and unfinished jobs may need to restart.

OpenAI endpoints must accept `max_completion_tokens` for requests with an output limit. Anthropic continues to use `max_tokens`.

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.11/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.11/Finch-0.0.11-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
