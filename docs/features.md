# Working with recordings

## Record or import

**Record** uses the default microphone. For meetings, enable system audio to include other applications and grant the requested operating system permissions. Pause and resume, or minimize the recorder and use the floating controls. Stop to preview and name the recording.

**Import** accepts WAV, MP3, M4A, WebM, OGG and FLAC files up to 500 MB and two hours. You can also drop a file into the library. Finch works with a normalized 16 kHz mono WAV copy and leaves the source file in place.

Choose **Save** to keep the recording local. **Save & transcribe** saves it and sends audio to the selected speech API. You can also choose **Transcribe** later. Set up or switch connections in [API profiles](quickstart.md#manage-api-profiles).

In **Settings → General → Transcript language**, choose **Auto-detect** (default), **English**, or **中文**. This tells the speech provider which language is spoken in the audio. It applies to future transcriptions and leaves existing transcripts, the interface language, and the note language unchanged.

## Review a meeting

1. Search titles in the left sidebar and select a recording. Drag the waveform to seek. Use the scissors to trim or remove silence. **Save as new** keeps both versions. **Replace** clears the transcript and processing caches but retains notes, which may refer to the old audio.
2. Choose **Identify speakers** for an offline review of who spoke when, or transcribe to get text. Fast mode can show text before speaker labels arrive. Select a running recording for progress and cancellation. See [processing modes and retries](long-audio.md).
3. Click a timestamp to listen. Check transitions marked **≈** against the audio before quoting anyone. Scroll to pause automatic following and select **Follow playback** to resume.
4. Filter by speaker or click a name to rename that speaker within the recording. [Enroll your own voice](voiceprint-profiles.md) to recognize your turns across recordings.

## Write and export

Use **Transcript**, **Notes** and **Chat** in the recording header to switch views without interrupting playback. Choose **Collapse player** to replace the waveform with a slim seek bar and playback controls. **Expand player** restores the waveform. Finch remembers your choice until you close the app.

**Notes** shows a grid of this recording’s notes, newest first. Open a card to read the note, then choose **Edit** to change the title or Markdown. **Done** saves your changes and returns to reading. **All notes** takes you back to the grid. With autosave off, choose **Save** or **Done** before leaving to keep your edits. Use the note’s **⋯** menu to export or delete it.

Choose **New note** to get started.

- **Choose a template** lets you pick or create a template, select an AI profile and choose **Generate note**.
- **Generate AI summary** uses the meeting summary template, your note settings and the active AI profile.
- **Write a blank note** opens the editor immediately, even without a transcript.

AI notes require a transcript. Review the destination before confirming. Finch sends the saved transcript, template instructions and relevant writing preferences to that model. The finished note opens for reading if you stay on the grid. If you move on, you can find it later in the same recording’s grid.

### Make a template

Choose **Settings → Notes → Manage note templates** or **Notes → New note → Choose a template**. Browse meeting summaries, action items, key decisions, follow-up emails, project updates, interview insights, study notes and open questions. You can browse and edit templates without an AI profile.

Select **New template** or duplicate an existing template. Give it a name and describe who will read the note, what to include and how to organize it. If the instructions are blank, **Use example prompt** inserts a meeting handoff you can adapt. Finch appends the transcript automatically. Place `{{TRANSCRIPT}}` once in the instructions to position it yourself. **Save template** adds it to **My templates** on this computer. You can edit or delete your copies without changing existing notes.

### Preferences and exports

Use **Settings → Notes** for output language, summary style, format and autosave. Export WAV audio, a TXT transcript or a saved Markdown note from the toolbar. Deleting a recording removes the managed audio, transcript, notes, chats and cached analysis from the library. Exported copies and data already received by a provider are separate.

## Ask about a recording

Open **Chat** and type a question or pick a suggestion to edit. Press Enter to send or Shift+Enter to add a line. Finch needs a saved transcript or at least one note with text. Choose an AI profile under **Settings → Models → AI model**. Check the model and destination by the send button.

The first question for each recording and model during a session asks for confirmation. Each request sends the full saved transcript, all saved notes with text, your question and completed turns from the current conversation since the sources last changed. Chat excludes audio, unsaved drafts and other conversations. If you switch providers, the new provider receives the relevant history when you send your next question. If the model rejects the input length, start a new chat or choose a model with a larger context window.

Select a transcript timestamp to play the audio or a note citation to open the note. Hover or focus to preview the source. **≈** marks approximate timing. Check important claims against the original evidence. Finch disables old citations after the sources change.

Use **Copy answer** to copy the reply with readable source labels. Use **New chat** to start a separate conversation. Finch names it from your first question. Switch chats with the title menu and use **⋯** to rename or delete one. **Stop** keeps the partial reply visible. **Retry** sends the question again. Incomplete answers stay out of future prompts. Chats are saved locally. Deleting a chat cannot recall information already sent to a provider.

## Keyboard shortcuts

| Action | macOS | Windows |
| --- | --- | --- |
| Record | ⌘ N | Ctrl N |
| Import | ⌘ O | Ctrl O |
| Search | ⌘ F | Ctrl F |
| Settings | ⌘ , | Ctrl , |
| Save a note | ⌘ S | Ctrl S |

Outside interactive controls, press Space to play or pause and the left or right arrow to skip 15 seconds.
