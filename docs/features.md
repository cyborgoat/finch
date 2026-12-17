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

Open **Notes** to write Markdown. In a wide window, drag the divider to adjust the space beside the transcript. At smaller widths, **Notes** and **Transcript** switch views. Choose **Expand note** to hide the sidebar and player for a full-width writing surface. **Restore layout** brings them back without closing the note.

Choose **New note** to write a separate note for the same recording, even without a transcript. Give it a title, then use the dropdown above the title to switch between notes. With autosave on, Finch saves your edits before switching. With autosave off, choose **Save** to keep your edits before switching.

Choose **Browse templates** on an empty page or **Templates** beside an existing note to preview the instructions. Select the AI profile, choose **Generate note** and review the destination before confirming. Finch sends the saved transcript, template instructions and relevant writing preferences to that model. Each generated note appears alongside your other notes.

### Make a template

Choose **Settings → Notes → Manage note templates** or **Notes → Templates**. Browse meeting summaries, action items, key decisions, follow-up emails, project updates, interview insights, study notes and open questions. You can browse and edit templates without an AI profile.

Select **New template** or duplicate an existing template. Name it and describe the desired output. For example, try “List each customer request, the reason behind it and any promised next step. Group by customer.” Finch appends the transcript automatically. Place `{{TRANSCRIPT}}` once in the instructions to position it yourself. **Save template** adds it to **My templates** on this computer. You can edit or delete your copies without changing existing notes.

### Preferences and exports

Use **Settings → Notes** for output language, summary style, format and autosave. Export WAV audio, a TXT transcript or a saved Markdown note from the toolbar. Deleting a recording removes the managed audio, transcript, notes and cached analysis from the library. Exported copies and data already received by a provider are separate.

## Keyboard shortcuts

| Action | macOS | Windows |
| --- | --- | --- |
| Record | ⌘ N | Ctrl N |
| Import | ⌘ O | Ctrl O |
| Search | ⌘ F | Ctrl F |
| Settings | ⌘ , | Ctrl , |
| Save a note | ⌘ S | Ctrl S |

Outside interactive controls, press Space to play or pause and the left or right arrow to skip 15 seconds.
