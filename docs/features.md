# Working with recordings

## Record or import

**Record** uses the default microphone. For meetings, enable system audio to include other applications and grant the requested operating system permissions. Pause and resume, or minimize the recorder and use the floating controls. Stop to preview and name the recording.

**Import** accepts WAV, MP3, M4A, WebM, OGG and FLAC files up to 500 MB and two hours. You can also drop a file into the library. Finch works with a normalized 16 kHz mono WAV copy and leaves the source file in place.

Choose **Save** to keep the recording local. **Save & transcribe** saves it and sends audio to the selected speech API. You can also choose **Transcribe** later. Set up or switch connections in [API profiles](quickstart.md#manage-api-profiles).

## Review a meeting

1. Search titles in the left sidebar and select a recording. Drag the waveform to seek. Use the scissors to trim or remove silence. **Save as new** keeps both versions. **Replace** clears the transcript and processing caches but retains notes, which may refer to the old audio.
2. Choose **Identify speakers** for an offline review of who spoke when, or transcribe to get text. Fast mode can show text before speaker labels arrive. Select a running recording for progress and cancellation. See [processing modes and retries](long-audio.md).
3. Click a timestamp to listen. Check transitions marked **≈** against the audio before quoting anyone. Scroll to pause automatic following and select **Follow playback** to resume.
4. Filter by speaker or click a name to rename that speaker within the recording. [Enroll your own voice](voiceprint-profiles.md) to recognize your turns across recordings.

## Write and export

Open **Notes** beside the transcript. At narrower widths, switch between tabs. Each recording can have multiple Markdown notes. Start a blank note offline, or choose an AI profile to generate a meeting summary, action items, key decisions or a follow-up email from the saved transcript. Review names and edits before sending transcript text to the model.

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
