Finch 0.0.2 brings speaker labels into transcription, adds timestamped side notes and lets you chat alongside your recording.

## Recording and notes

- Choose microphone, system audio or both before recording. Mute either source from the main or floating recorder. **All muted** keeps the timer running and records silence.
- Choose **Transcribe** to get text and speaker labels together. Finch identifies speakers on your device when **Settings → Speakers → Separate speakers on this device** is on.
- Click or drag the waveform to jump to a moment in the recording. The transcript scrolls to that point and highlights each segment as it plays.
- Speaker filters list named speakers first, then automatic labels. Each group is sorted by total speaking time, longest first.
- Add a Markdown side note to a transcript segment. Expand its one-line preview, search annotations or export them with timestamps and original quotes.

## Chat and AI

- Resize or expand the Chat sidebar. Each tab keeps its own draft, attachments and source choices. Type `@` to reference saved notes.
- Ask about a timestamp, speaker or segment such as `T12`. Use **Sources** to narrow the search and **Source activity** to see which excerpts Finch read. Finch uses local search when a model lacks tool support.
- Ask for edits to a note or selection, create a cited recap or draft a side note. Review changes before applying them.
- Summaries and templates can retry one empty response per job. If final writing fails after a long review, open the **Recovery draft** in Notes and retry the final step without repeating the review.
- Chat handles incomplete tool calls from OpenAI-compatible gateways. If a review batch or final answer is empty, Finch can retry once per question. This may add a billable request.
- Full reviews and AI notes can send all permitted content in batches. Check the destination and provider costs before sending.

## Settings

- **Test connection** shows a notification for speech and language models. The result, elapsed time and any reported model limits stay beside the button. HTTP warnings appear separately.
- **Advanced settings** groups context window, maximum output, thinking effort and API compatibility. New profiles use **Auto** for token limits and thinking effort.
- Fixed an issue where reserving the entire context window for a reply could block even a short question.
- When changing data folders, start fresh, open another library or migrate a copy. The original library stays in place. Re-enter API keys in a migrated copy.
- Go to **Settings → About → Check for updates** to check GitHub for new releases and open the official downloads page.

[Storage options](https://github.com/x21labs/finch/blob/v0.0.2/docs/quickstart.md#choose-a-data-folder) · [Side notes](https://github.com/x21labs/finch/blob/v0.0.2/docs/features.md#annotate-a-recording) · [Review AI edits](https://github.com/x21labs/finch/blob/v0.0.2/docs/features.md#review-ai-edits)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.2/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.2/Finch-0.0.2-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
