# Working with recordings

## Record or import

**Record** uses the default microphone. For meetings, enable system audio to include other applications and grant the requested operating system permissions. Choose **Pause** to leave a break out of the audio and elapsed time.

Choose **Minimize** while recording or paused to keep a small timer above other apps. Drag the timer to move it. Finch remembers its position. You can pause or resume from the timer, or select **Restore Finch** to return to the full recorder without interrupting the session. **Stop and review** brings Finch back so you can listen, name the recording and decide whether to save or discard it.

**Import** accepts WAV, MP3, M4A, WebM, OGG and FLAC files up to 500 MB and two hours. You can also drop a file into the library. Finch works with a normalized 16 kHz mono WAV copy and leaves the source file in place.

Choose **Save** to keep the recording local. **Save & transcribe** saves it and sends audio to the selected speech API. You can also choose **Transcribe** later. Set up or switch connections in [API profiles](quickstart.md#manage-api-profiles).

In **Settings → General → Transcript language**, choose **Auto-detect** (default), **English**, or **中文**. This tells the speech provider which language is spoken in the audio. It applies to future transcriptions and leaves existing transcripts, the interface language, and the note language unchanged.

## Review a meeting

1. Search titles in the left sidebar and select a recording. Drag the waveform to seek. Use the scissors to trim or remove silence. **Save as new** keeps both versions. **Replace** clears the transcript and processing caches but retains notes, which may refer to the old audio.
2. Choose **Identify speakers** for an offline review of who spoke when, or transcribe to get text. Fast mode can show text before speaker labels arrive. Select a running recording for progress and cancellation. See [processing modes and retries](long-audio.md).
3. Click a timestamp to listen continuously. In a speaker-only preview, **Play turn** stops at the end of the turn. Check transitions marked **≈** against the audio before quoting anyone. Scroll to pause automatic following and select **Follow playback** to resume.
4. Filter by speaker or click a name to rename that speaker within the recording. [Enroll your own voice](voiceprint-profiles.md) to recognize your turns across recordings.
5. Select the magnifying glass in **Transcript** to find text within the visible turns. Use **Enter** and **Shift+Enter** to move between matches and **Escape** to close. Finding a match leaves playback alone. Click its timestamp to listen.

## Write and export

Use **Transcript**, **Notes** and **Chat** in the recording header to switch views without interrupting playback. Choose **Collapse player** to replace the waveform with a slim seek bar and playback controls. **Expand player** restores the waveform. Finch remembers your choice until you close the app.

**Notes** shows this recording’s notes, newest first. Open a card to read it or start a new note in Edit mode. Use **Edit / View** to preview your current draft without forcing a save. The formatting toolbar stays visible as you write. On smaller screens, open **More formatting** for images, tables, code blocks and dividers. The back arrow returns to the grid or the chat you came from.

In **Edit**, the last two toolbar buttons switch between **Rich text** and **Source mode**. Use Source mode to type or paste Markdown directly. **View** and Chat both render tables, inline math (`$x^2$`), display math (`$$x^2$$`) and fenced code blocks. Add a language such as `python` after the opening fence for highlighting. Use `mermaid` to draw a diagram. **Source** reveals its definition, and the copy button copies the original code. If a diagram cannot render, Finch shows the source.

Notes and Chat start with the compact player. Use **Expand player** to see the waveform. Finch remembers this choice separately from Transcript for the current session.

Use **Save** or the save shortcut to keep changes manually. With autosave off, leaving an edited note offers **Save**, **Discard** or **Keep editing**. If saving fails, choose **Retry save**. Use the note’s **⋯** menu to export or delete it.

Choose **New note** to get started.

- **Choose a template** lets you pick or create a template, select a language model profile and choose **Generate note**.
- **Generate AI summary** uses the meeting summary template, your note settings and the active language model profile.
- **Write a blank note** opens the editor immediately, even without a transcript. If you leave without editing the title or body, Finch discards the blank note. This also applies when you choose **Write a note** in Chat.

AI notes require a transcript. Review the active language model profile before selecting **Generate note**. Finch sends the saved transcript, template instructions and relevant writing preferences to that model. The finished note opens for reading if you stay on the grid. If you move on, you can find it later in the same recording’s grid.

### Make a template

Choose **Settings → Notes → Manage note templates** or **Notes → New note → Choose a template**. Browse meeting summaries, action items, key decisions, follow-up emails, project updates, interview insights, study notes and open questions. You can browse and edit templates without a language model profile.

Select **New template** or duplicate an existing template. Give it a name and describe who will read the note, what to include and how to organize it. If the instructions are blank, **Use example prompt** inserts a meeting handoff you can adapt. Finch appends the transcript automatically. Place `{{TRANSCRIPT}}` once in the instructions to position it yourself. **Save template** adds it to **My templates** on this computer. You can edit or delete your copies without changing existing notes.

### Preferences and exports

Use **Settings → Notes** for output language, summary style, format and autosave. Export WAV audio, a TXT transcript or a saved Markdown note from the toolbar. Deleting a recording removes the managed audio, transcript, notes, chats and cached analysis from the library. Exported copies and data already received by a provider are separate.

## Customize the workspace

Open **Settings → Appearance** to choose System, Light or Dark mode. System follows your computer. Choose Compact or Comfortable spacing, then select a reading size for transcript text, notes and chat. Light uses warm paper and green accents. Dark uses charcoal and mint green. The defaults are System, Compact and Default text size.

Search Settings for a term like “tokens”, “certificate” or “folder” to find the matching sections. Changes to General, Appearance, Speakers and Notes save automatically. Your name saves when you leave the field. When you leave a model profile or note template with pending changes, choose **Save**, **Discard** or **Keep editing**.

**Settings → About** shows your version, documentation and license links. **Check for updates** contacts GitHub when you click it. Open the release page to download an update. **Copy diagnostics** copies only the displayed version, platform, language, theme and window size.

## Ask about a recording

Open **Chat** and type a question or pick a suggestion to edit. Press Enter to send or Shift+Enter to add a line. Finch needs a saved transcript or at least one note with text. Choose a language model profile under **Settings → Language models**. Check the model and destination by the send button.

Review **What Finch sends** in **Settings → Language models**. Sending a question starts the request immediately. Each request sends the full saved transcript, all saved notes with text, your question and the most recent completed turns that fit since the sources last changed. Earlier turns stay in your chat history. If the sources and question alone exceed the context budget, Finch asks you to adjust the model settings before sending. Chat excludes audio, unsaved drafts and other conversations. If you switch providers, the new provider receives the relevant history when you send your next question. If the model rejects the input length, start a new chat or choose a model with a larger context window.

When the model sends visible reasoning, **Thinking** opens as it streams and folds when the answer starts. Select it to review the text later. Finch saves it locally with the chat and excludes it from follow-up requests, copied answers and note drafts. Models that only return an answer skip this section.

Use **Copy answer** to copy the reply with readable source labels. **Stop** keeps the partial reply visible. **Retry** sends the question again. If a retry also fails, you can still copy the previous partial answer. Incomplete answers stay out of future prompts.

Select **Create note** under a completed reply to open a draft with the question as its title and the reply as Markdown. This makes no new model request. You can preview the draft and go back to Chat without changing the recording. **Save** keeps it immediately. Once you edit it, your usual autosave setting applies. Saving a new note changes the sources for future questions, which can disable links in earlier replies.

### Check a citation

For a question like “What did June say about Import?”, name the speaker in **Transcript** first. When Finch finishes answering, hover over a citation or focus it with the keyboard to preview the source.

- Select **Transcript · 00:18** to play from 18 seconds. Switch to **Transcript** to follow the words as the audio plays. **≈** marks estimated timing.
- Select a **Note** citation to read the saved note. A transcript without timing can be previewed but has no playback link.
- If the answer shows **Sources changed**, Finch has disabled the old links. Ask again to use the current transcript and notes.

A model may return plain text such as `[[T1],[T2],[T3]]`. Each `T` number refers to a transcript segment in order, starting at 1. Under **Transcript**, select **All** if a speaker filter is active, then click the corresponding row’s timestamp. An `N` number refers to a saved note. You can also ask the model to cite each source separately, like `[[T1]] [[T2]] [[T3]]`. Check the words yourself before quoting them.

### Manage chat tabs

- Select **+** to start a chat. Finch saves the conversation locally when you send your first question. Double-click its tab to rename it.
- Drag tabs to reorder them. Each recording remembers its open saved tabs and active conversation across restarts. Unsent drafts stay in memory while Finch runs. A dot marks a draft.
- Select **×** to close a tab. **History** lists this recording’s saved conversations by recent activity. Search by title and select a result to reopen it. A checkmark identifies open tabs.
- You can switch tabs while a reply streams. Follow the progress indicator back to that conversation to stop it. Only one reply can run at a time per recording.
- Use **⋯ → Delete chat** to permanently remove a conversation and its messages. Deletion cannot recall information already sent to a provider.

## Keyboard shortcuts

Open **Settings → Shortcuts** to search the list. With a chat tab focused, press ← or → to switch tabs, Home or End to jump to either end, and Option (macOS) or Alt (Windows) with an arrow to move the tab. Press forward Delete to close it.

| Action | macOS | Windows |
| --- | --- | --- |
| Record | ⌘ N | Ctrl N |
| Import | ⌘ O | Ctrl O |
| Search recording titles | ⌘ F | Ctrl F |
| Settings | ⌘ , | Ctrl , |
| Save a note | ⌘ S | Ctrl S |
| Switch between Edit and View | ⌘ Shift E | Ctrl Shift E |

Outside interactive controls, press Space to play or pause and the left or right arrow to skip 15 seconds.
