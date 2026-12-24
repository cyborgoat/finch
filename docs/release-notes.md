Finch 0.0.8 groups transcript turns, improves playback navigation, streams Quick check results and adds zoomable note text.

## Review transcripts and playback

- Consecutive segments from one speaker share a heading, with a new paragraph after a five-second pause. Play beside a timestamp stops at the end of the turn, or choose **⋯ → Play continuously from here**. Expand a turn's segment count to listen to individual segments.
- Renaming a speaker updates every segment from that detected speaker across the recording. Choose **This turn** or **This segment** for a one-off correction, or **Speakers** to rename every instance of a displayed name.
- Hover or drag over the waveform to preview a time, release to seek without changing playback state, zoom with **+** and **−**, pan or choose **Fit**, and click the clock to jump to `MM:SS` or `HH:MM:SS`. Trimming now supports **Set start here**, **Set end here** and **Preview selection**.

## Smarter Quick check and cleaner workspace

- **Quick check** streams confirmed corrections as batches finish (up to three concurrent batches on remote profiles, one locally), selects clear typos immediately, and hides unconfirmed spelling guesses even if AI review stops or fails. Longer repeated phrases at segment boundaries appear unchecked for listening first.
- **Notes** shows a temporary card while a note is generating. Hold **⌘** (macOS) or **Ctrl** (Windows) and scroll, or use **⌘ / Ctrl + / − / 0**, to resize note text across Edit, View and Markdown source modes.
- Remote HTTP warnings now appear only when adding a model profile or changing its Base URL. Routine setup notices stay out of the main workspace and the closed Chat selector shows only the model name.

[Review a meeting](https://github.com/x21labs/finch/blob/v0.0.8/docs/features.md#review-a-meeting) · [Transcript corrections](https://github.com/x21labs/finch/blob/v0.0.8/docs/features.md#correct-a-transcript)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.8/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.8/Finch-0.0.8-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
