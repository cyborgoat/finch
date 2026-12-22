**Already installed 0.0.2?** [Download the updated installer](#downloads) and quit Finch before reinstalling. This build replaces earlier 0.0.2 installers. The update checker only detects higher version numbers.

## What changed in this build

- **Test connection** shows a notification for speech and language models. The result, elapsed time and any reported model limits stay beside the button. HTTP warnings remain separate from the result.
- **Transcribe** now includes speaker identification when enabled in **Settings → Speakers**. The separate speaker-only action has been removed. Existing speaker turns remain available for playback.

## Other improvements in 0.0.2

- Opening a new chat gives you a separate conversation. Unsent messages, attached notes and source choices stay with their tabs, even while another tab is receiving an answer.
- Chat handles empty responses and incomplete tool calls from OpenAI-compatible gateways. Ask about a timestamp, speaker or segment such as `T12`. Finch can retry one empty answer or review batch per question, which may add a billable request.
- Transcript rows have a single note action. Select a one-line preview to read the full annotation.
- The chat composer has a smaller stop icon and shows **Sources** only when there are choices. It no longer repeats a certificate exception you already confirmed for a profile.
- Use **Settings → About → Check for updates** to check GitHub for newer releases and open the official downloads page.

## Recording and notes

- Choose microphone, system audio or both before recording. Mute and unmute each selected source from the main or floating recorder. **All muted** keeps the timer running and records silence.
- Add Markdown side notes to transcript segments, search annotations and export them with timestamps and original quotes.
- When changing data folders, start fresh, open another library or migrate a copy. The original library stays in place. Re-enter API keys in a migrated copy.

## Chat and AI

- Resize or expand the Chat sidebar. Type `@` to reference one or more saved notes from the recording.
- Ask for edits to a note or selected passage, create a cited recap or draft a side note. Review changes before applying them.
- Chat reads relevant excerpts from your chosen sources. A full review can send all permitted content in batches. Expand **Source activity** to see reads. Providers without tool support use local search.
- Long reviews and AI notes can make multiple requests. Check the destination and provider costs before sending.

## Model settings

- **Advanced settings** groups context window, maximum output, thinking effort and API compatibility. New profiles use **Auto** for token limits and thinking effort. Existing token choices are preserved.
- Fixed an issue where reserving the entire context window for a reply could block even a short question.

[Storage options](https://github.com/x21labs/finch/blob/v0.0.2/docs/quickstart.md#choose-a-data-folder) · [Side notes](https://github.com/x21labs/finch/blob/v0.0.2/docs/features.md#annotate-a-recording) · [Review AI edits](https://github.com/x21labs/finch/blob/v0.0.2/docs/features.md#review-ai-edits)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.2/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.2/Finch-0.0.2-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
