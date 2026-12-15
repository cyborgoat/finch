# Working with recordings

**Record** uses the default microphone. Enable system audio to include other applications. Grant the requested permissions in the operating system. Pause and resume, or minimize the recorder and use the floating controls. Stop to preview, name, and save the audio.

**Import** accepts WAV, MP3, M4A, WebM, OGG, and FLAC files up to 500 MB and two hours. You can also drop a file into the library. The desktop library uses a normalized 16 kHz mono WAV copy. Your original file stays where it was.

Search by title. Drag the waveform to seek. When timed segments are available, click a timestamp to play from that point. Scroll to suspend following, then choose **Follow playback** to resume. Click a speaker label to rename that speaker within the recording. Filter by speaker at the top of the transcript. [Enroll your own voice](voiceprint-profiles.md) to recognize your turns on this device.

Use the scissors to trim or remove silence. **Save as new** preserves the previous recording. **Replace** clears the transcript and retains the notes. A failed or cancelled transcription keeps the last successful result. Retrying starts a new API request and may incur charges.

You can follow background jobs in the recording list. Select a recording to see elapsed time, completed speaker turns or audio parts, and the cancel button. For combined jobs, local speaker analysis accounts for the first third of the progress bar. Transcription accounts for the rest. Jobs that reuse existing speaker turns skip the analysis stage. When a task has no measurable progress yet, Finch shows an activity bar and elapsed time.

The notes pane supports multiple Markdown notes per recording and switches to a tab when space is limited. Use **Settings → Notes** to change output language, summary style, format, and autosave. Export WAV audio, a TXT transcript, or the saved Markdown note from the toolbar.

Deleting a recording removes its managed audio, transcript, and notes from the library. Provider-side data handling is governed by the provider you selected.
