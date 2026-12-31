# Working with recordings

English · [简体中文](zh-CN/features.md)

## Record or import

Before recording, open **Settings → Sound check**. Include the microphone, system audio, or both and choose **Start check**. Speak normally or play audio in another app. Watch the meters and adjust each source from 0% to 200%. At 100%, Finch keeps the original level. If a source is too loud, lower its volume and try again.

Choose **Stop check** or wait 10 seconds to listen back. **Cancel** skips the preview. Finch deletes the temporary sample when you leave Sound check or run another check. The levels carry over to new recordings in Finch. They leave playback, existing recordings and device volume unchanged.

Choose **Record**, select **Microphone**, **System audio**, or both, then choose **Start recording**. Finch starts with the microphone selected by default. System audio records sound from other apps. Select system audio alone to record without opening your microphone.

The recorder shows a separate level meter for each selected source. If an unmuted source stays quiet for 15 seconds, Finch flags it so you can check your input or the app playing audio. Recording continues.

Use the microphone and speaker buttons in the recorder, compact bar, or floating timer to mute and unmute the sources you selected. A crossed-out icon means that source is muted in Finch. Your computer's volume and microphone settings in other apps stay unchanged. **All muted** means Finch records silence while the timer continues. Choose **Pause** to leave a break out of the audio and elapsed time. Resuming keeps your mute choices.

Choose **Minimize** while recording or paused to keep a small timer above other apps. Drag the timer to move it. Finch remembers its position. You can pause or resume from the timer, or select **Restore Finch** to return to the full recorder without interrupting the session. **Stop and review** brings Finch back so you can listen, name the recording and decide whether to save or discard it.

**Import** accepts WAV, MP3, M4A, WebM, OGG and FLAC files up to 8 GiB and six hours. You can also drop a file into the library. Finch works with a normalized 16 kHz mono WAV copy and leaves the source file in place.

Choose **Save locally** to keep the recording on this device. **Save & transcribe** saves it and sends audio to the selected speech API. You can also choose **Transcribe** later. Open the speech model menu to check the server when switching profiles. **Settings → Speech models → What Finch sends** explains what the service receives. See [API profiles](quickstart.md#manage-api-profiles) for setup.

In **Settings → General → Transcript language**, choose **Auto-detect** (default), **English**, or **中文**. This tells the speech provider which language is spoken in the audio. It applies to future transcriptions and leaves existing transcripts, the interface language, and the note language unchanged.

## Find a recording

The library shows a preview, duration, note count and processing status. Filter to recordings with transcripts, recordings with notes or jobs in progress. **Processing** includes active chats. Select the spinner beside another recording to return to its active conversation. Open **More actions → Pin recording** to keep a recording at the top.

**Search library** searches titles, transcripts, saved notes and side notes locally. Each recording can show a matching excerpt for each type of content. Select an excerpt to open the match. Timed matches show their timestamp.

For a transcribed recording, open **More actions → Rename → Suggest title with AI** to send transcript excerpts to the active language model. Closing the dialog cancels a pending suggestion. Review or edit the suggestion, then choose **Save** to rename the recording.

## Review a meeting

1. Select a recording. Hover or drag over the waveform to preview a time. Release to seek without changing the playback state. Click the clock and enter `MM:SS` or `HH:MM:SS` to jump directly. Zoom with **+** and **−**, scroll horizontally or drag the bar beneath the waveform to pan, and choose **Fit** for the full recording. Finch remembers playback position and speed on this device. To trim, open the scissors, seek to each boundary and choose **Set start here** and **Set end here**. Use **Preview selection** before saving. **Save a copy** keeps both recordings. **Replace original** clears the transcript and processing caches but keeps notes that may refer to the old audio.
2. Choose **Transcribe**. Finch automatically identifies speakers locally when **Settings → Speakers → Separate speakers on this device** is on. Fast mode can show text before speaker labels arrive. Select a running recording for progress. Finch asks before cancelling and discarding unfinished work. See [processing modes and retries](long-audio.md).
3. Consecutive segments from one speaker share a heading. A pause of five seconds or more starts a new paragraph. Play beside the timestamp stops at the end of the turn. Choose **⋯ → Play continuously from here** for uninterrupted playback. Select the segment count to listen to individual segments. Scrolling pauses automatic following. Seeking keeps your search and filters in place. **Follow playback** clears filters and centers the playing segment. Finch keeps it centered until you scroll away.
4. Use the speaker chips to filter. Click **Speaker 1** or another label beside a timestamp, enter a name and choose **Save**. All turns with that label are updated, even outside the filter. Giving another speaker the same name groups their turns automatically. Click the name to rename the whole group. **Undo** is available for ten seconds. This leaves your [saved voices](voiceprint-profiles.md) unchanged.
5. Select the magnifying glass in **Transcript** to find text within the visible turns. Use **Enter** and **Shift+Enter** to move between matches and **Escape** to close. The waveform marks matching segments. Search is literal by default. Turn on **Include variants** to add similar spellings and sounds in spoken text. A dashed underline and a separate count identify similar matches. Side notes always use literal matching. Finding a match leaves playback alone. Expand a merged turn to play the segment containing the match.

After transcription, choose **Generate summary** or **Check spelling** in the transcript toolbar. Open **Chat** for general questions. You can also generate a summary from **Notes → New note**. If you need to configure a model, close Settings after setup and continue the task from the recording.

Chat suggests actions based on what you're reviewing. Open a note to improve the writing, shorten it or extract tasks. With multiple side notes, you can ask for a recap or review open questions. You can edit the suggested prompt before sending.

## Correct a transcript

Select text within a segment to **Ask Finch**, **Edit text**, **Find variants**, add a side note or copy with a timestamp. In narrow panes, find the last two actions under **⋯**. **Ask Finch** opens Chat with the quotation and offers to explain, correct or translate it.

Choose **Edit text** to edit the selection or choose **⋯ → Edit transcript** for the whole segment. Change the text and choose **Save** or **Cancel**. Direct editing works offline. For a transcript without timestamps, edit the text as one block. Wait until processing finishes before editing.

In **Chat**, type `@` to see nearby turns and saved notes. Enter a time such as `@00:14` or `@01:03:20`, or choose a turn with the arrow keys and Enter. If a time falls in silence or several speakers match, select a segment by its speaker and preview. Click the timestamp to reveal that segment in Transcript. Remove the reference with ×.

For example, type “At @00:14, the term map is actually called MAAP.” Finch sends your instruction and the selected transcript segment to the language model. Audio stays on your device. Use one segment per request, without note attachments. Review the highlighted changes, then choose **Accept correction** or **Reject**. Asking a question about a segment also works without requesting an edit.

To fix a recurring name without sending anything to a model, select the name and choose **Find variants**. Enter the preferred spelling. Finch searches the saved transcript for similar spellings, sounds and spacing, including English names and Mandarin homophones. Turn on **Include weaker matches** to widen the search. You can also choose **Find other occurrences** after saving a short manual substitution.

In Chat, ask “Can you check for typos?” or “请帮我校对一下这段转写”. To correct a specific name, try “It’s spelled Acme” or “Replace Finhc with Finch.”

You can also choose **Check spelling** in the transcript toolbar or **+ → Check spelling** in Chat. The highlighted button shows that spelling mode is active. Add optional instructions or leave the input empty, then press **Enter** or **Send**. Select **×** to return to ordinary Chat.

- Chat requires a configured language model. **Check spelling** and clear typed requests run locally. For several substitutions, put up to 12 pairs on separate lines or separate them with semicolons, such as `Finhc → Finch; "Acme Lab" → "Acme Labs"`. Finch can ask the model to interpret less specific instructions.
- **Suggested corrections** starts with clear typos and explicit replacements selected. **Possible matches** includes similar words, names, vocabulary variants, Mandarin homophones and possible repetitions. These start unchecked. Review them by listening or selecting individual occurrences.
- Choose **Check context with AI** on the results card to send short excerpts around unresolved matches to the selected model. Repetitions stay local. You can return to the card later while the sources are unchanged. Start a fresh check after editing the transcript.
- AI checks up to 16 matches per batch, with up to three remote batches or one local batch at once. Confirmed fixes become selected until you change a checkbox. Matches the AI recommends keeping or finds uncertain remain visible.
- An active spelling review can run as long as the model keeps sending output. After 3 minutes without new output or batch progress, Finch shows how many matches remain. **Continue checking** resets the idle timer and keeps the same check running. **Stop checking** keeps the suggestions already shown. If the model is busy with other work, you can choose **Keep waiting**.
- To change the interval, open **Settings → Language models → Edit → Advanced settings → Spelling check idle timeout**. Each profile can use 1, 2, 3, 5 or 10 minutes.
- If the model skips a match or sends a malformed reply, Finch keeps valid decisions and automatically retries unresolved matches. A batch can retry once, with at most two extra review requests per check. If any matches remain unchecked, Chat shows the count and reason. Choose **Check context with AI** again to check only the remaining matches.
- To check every passage, ask “Check the entire transcript for misspellings.” Finch can send the transcript and matching vocabulary in batches to the selected model. Spelling checks exclude audio and notes.

Click a timestamp to listen, then select a whole group or individual occurrences. For example, keep “open the map” unchanged when correcting the product name. During a check, **Discard** removes just that occurrence. The check continues even if the list is empty. **Stop** ends the check and keeps the remaining suggestions available in this session.

Choose **Apply selected** at any time. Finch applies those corrections immediately and continues checking. You can apply later suggestions separately. **Undo** reverses the most recent selection. Once the check ends, **Discard all** clears the remaining suggestions. Use **Stop** on the results card to end a context check.

After accepting a correction, choose **Remember this spelling** beside a corrected term to save the preferred spelling and the misheard form in this library. For a timestamped edit, this option appears for short replacements. Saving a term is optional and independent of transcript Undo.

Open **Settings → Vocabulary** to search, add, edit or remove terms. Enter the **Preferred spelling** and list any **Other spellings in transcripts** one per line. Finch uses the entries for local matching and may send relevant terms to your chosen model for AI reviews. You still choose which occurrences to change. Chat also uses matching vocabulary locally to find relevant transcript passages. It sends the original passages to the model. For new transcription and note requests, each profile has its own opt-in setting.

- **Settings → Speech models → Vocabulary hints** lets you select up to 20 preferred terms, limited to 200 estimated tokens. Finch sends only those spellings with each audio request, including retries. Support depends on the model. Clear the selection if the model rejects prompts.
- **Settings → Language models → Send matching vocabulary when generating notes** includes only terms and variants matched locally to each passage, as space permits. No extra model call is required.
- Both options start off. Duplicating a profile or changing its Base URL clears the selection. Removing or renaming a preferred spelling removes it from speech hint selections.

### Retry a single segment

Choose **⋯ → Transcribe this segment**. In a grouped turn, expand the segment list to choose an exact row. Preview the saved audio range, especially if timing is estimated. Select a saved speech model and choose **Transcribe**. The choice applies only here. Finch sends this segment to that model, including any enabled vocabulary hints. Compare the highlighted text, optionally choose **Edit**, and **Apply** or **Cancel**. Speaker, timing and neighboring text stay unchanged. The standard ten-second Undo applies. To save a voice sample instead, see [Saved voices](voiceprint-profiles.md).

All editing methods preserve the speaker and timing. **Undo** is available for ten seconds after saving. The updated text appears in search, transcript exports, linked side-note quotations and future model requests. Existing notes and annotations keep their own wording. For new edits, **Edited · Show original** reveals the wording before the first change. If you choose **More actions → Transcribe again**, Finch warns before replacing corrections. Failed or cancelled transcription keeps them.

### Import vocabulary from a file

Open **Settings → Vocabulary → File format guide**. Choose TXT, CSV or TSV and select **Copy example**. Paste into a plain-text editor, replace the sample terms and save as UTF-8 with the matching extension. If you use a spreadsheet, export it as UTF-8 CSV or TSV.

Each file can contain up to 10,000 data rows and must be 5 MiB or smaller. Keep each spelling on one line, up to 100 characters, with no control characters. Finch trims surrounding whitespace and ignores blank lines and empty variant cells.

#### [vocabulary.txt](../src/desktop/examples/vocabulary.txt)

Write one preferred spelling per line without a header. Spaces and commas within a name are preserved.

```text
Finch
Acme, Inc.
飞书
```

#### [vocabulary.csv](../src/desktop/examples/vocabulary.csv)

The first column must contain the preferred spelling. Each additional column can contain one spelling found in transcripts. Use the example header or omit it. Custom column names may be imported as terms. Separate columns with commas. Put double quotes around fields containing commas or double quotes. Double each internal quote, so `"Project ""Finch"""` imports as `Project "Finch"`.

```csv
term,variant1,variant2
Finch,Finhc,Finchh
"Acme, Inc.",Acme Inc
飞书,飞叔,非书
```

#### [vocabulary.tsv](../src/desktop/examples/vocabulary.tsv)

Use the same column order and optional header as CSV. Separate columns with a literal tab. Spaces and commas within a name are preserved. Copy the example below to keep the tabs intact.

```tsv
term	variant1	variant2
Finch	Finhc	Finchh
Acme, Inc.	Acme Inc
飞书	飞叔	非书
```

#### Preview and import

Choose **Import from file** and select your saved file. The preview shows new and updated terms, duplicate rows, and the line numbers and reasons for invalid rows. If any spelling in a row is invalid, the whole row is skipped. Choose **Import valid rows** to continue, **Choose another file** to select a corrected file, or **Cancel** to leave the library unchanged.

Finch compares spellings without regard to case. It keeps the saved preferred spelling and existing variants, merging only new variants. For repeated new terms, the first spelling wins. Reimporting the same file adds no duplicates. Import runs locally and leaves your transcripts unchanged.

## Annotate a recording

For a merged turn, expand the segment list. Choose **⋯ → Add side note** beside the segment to write a Markdown annotation. Each saved row has room for one side note. Live transcription previews can change, so wait for transcription to finish before annotating. Manual annotations work offline and follow your note autosave setting.

Select a one-line note preview to expand it. Choose **Side notes** to see all annotations in full. Search matches transcript text and side notes. Use a timestamp to listen, the pencil to edit, or **Export → Side notes .md** to export a timestamped copy with the linked transcript quotations. To remove a side note, open its editor and choose the trash button.

After retranscription, Finch reattaches an annotation when its quote and timing have a unique match. Other annotations remain available for review with their original quotes. Replacing the audio also disables playback from earlier annotations.

## Write and export

When you ask about a name, Chat automatically looks for similar spellings and pronunciations within the allowed transcript. For example, “What did we discuss about MAAP?” can find a passage transcribed as “map”. Check similar matches in source activity and use the citations to verify the original words. Searching never edits the transcript.

Switch between **Transcript** and **Notes** in the recording header. Toggle **Chat** to work alongside either view. Drag the divider to resize Chat or use the expand button to give it the full workspace. On smaller windows Chat overlays the recording. Finch remembers the sidebar width and visibility. Notes starts with a compact player. **Expand player** shows the waveform and **Collapse player** restores the slim seek bar. Finch remembers this choice separately for Transcript and Notes until you close the app.

**Notes** shows this recording’s notes, newest first. A temporary card marks a note being generated. Open a saved card to read it or start a new note in Edit mode. Use **Edit / View** to preview your current draft without forcing a save. The formatting toolbar stays visible as you write. On smaller screens, open **More formatting** for images, tables, code blocks and dividers. The back arrow returns to the grid or the chat you came from.

To resize text in a note, hold **⌘** on macOS or **Ctrl** on Windows and scroll over the note. Finch remembers the zoom level on this device across Edit, View and Markdown source mode. Zoom affects only how notes look on screen.

In **Edit**, the last two toolbar buttons switch between **Rich text** and **Source mode**. Use Source mode to type or paste Markdown directly. **View** and Chat both render tables, inline math (`$x^2$`), display math (`$$x^2$$`) and fenced code blocks. Add a language such as `python` after the opening fence for highlighting. Use `mermaid` to draw a diagram. **Source** reveals its definition, and the copy button copies the original code. If a diagram cannot render, Finch shows the source.

Use **Save** or the save shortcut to keep changes manually. With autosave off, leaving an edited note offers **Save**, **Discard** or **Keep editing**. If saving fails, choose **Retry save**. Use the note’s **⋯** menu to export or delete it.

Choose **New note** to get started.

- **Choose a template** lets you pick or create a template, select a language model profile and choose **Generate note**.
- **Generate summary** uses the meeting summary template, your note settings and the active language model profile.
- **Blank note** opens the editor immediately, even without a transcript. If you leave without editing the title or body, Finch discards the blank note. This also applies when you choose **Write a note** in Chat.

AI notes require a transcript. Review the active language model profile before selecting **Generate note**. Finch sends the saved transcript, template instructions and relevant writing preferences to that model. The finished note opens for reading if you stay on the grid. If you move on, you can find it later in the same recording’s grid.

Choose **Settings → Notes → Note language** to request English or Simplified Chinese. The eight built-in template previews follow this setting independently of the interface and transcript languages. Finch requests the same language throughout review and writing. If a model answers in another language, Finch keeps that response without a translation request. Existing notes stay unchanged.

Choose **Settings → Notes → Summary style** to control how much detail Finch keeps when reviewing a transcript and writing a **Meeting summary**.

| Style | What to expect |
|---|---|
| Concise | A brief overview and up to five key outcomes. |
| Balanced (default) | A short overview and sections by topic covering context, decisions, next steps, owners, dates and open questions. |
| Detailed | Topic sections that also cover supporting evidence, alternatives, trade-offs, risks and the reasons given for decisions. |

**Summary format** controls whether the material after the overview appears as bullets or paragraphs. The meeting summary preview reflects your style, format and note language. These preferences apply to new summaries. Other templates keep their own structure. For exact wording, individual speakers or playback timestamps, ask in **Chat**.

**Action items** requests one checklist of outstanding commitments and agreed follow-ups. It excludes workshop exercises, examples, and work already completed or cancelled. Owners and due dates appear only when stated. If nothing remains open, the template asks for a short message saying so.

For long recordings, Finch can review and consolidate up to four batches at a time on remote models. It keeps the findings in transcript order. If the gateway rate-limits a request, Finch shows a waiting message and slows down for the rest of that note.

Finch automatically splits or shortens material during review, consolidation and writing when a request reaches the model’s limits. Each additional request may be billed. A **Reduced coverage** label means Finch used selected transcript excerpts for some material. Check important details against the transcript.

If final writing keeps reaching a limit, Finch saves an editable **Condensed summary** assembled locally. Choose **Refine summary** to create a separate note from the saved findings using the active language model. The original and your edits stay intact. Refinement uses the original findings, so edits to the summary do not change the material sent for refinement.

Choose **Cancel**, then **Cancel and discard** to discard generation progress and keep your saved notes. **Keep processing** leaves the job running. If generation fails or Finch closes unexpectedly during review, select **Resume generation**. Finch checks for matching saved steps even after restarting. See [long recordings and recovery](long-audio.md).

If a provider error interrupts writing after a multi-batch review, Finch saves the findings as a **Recovery draft** in Notes. While that job is the latest one for the recording, choose **Retry final summary** or **Retry final note** to continue from the saved findings. The draft stays in Notes. If you change the draft text, transcript, template or model settings, generate a new note instead.

### Make a template

Choose **Settings → Notes → Manage note templates** or **Notes → New note → Choose a template**. Browse meeting summaries, action items, key decisions, follow-up emails, project updates, interview insights, study notes and open questions. You can browse and edit templates without a language model profile.

Select **New template** or duplicate an existing template. Give it a name and describe who will read the note, what to include and how to organize it. If the instructions are blank, **Use example prompt** inserts a meeting handoff you can adapt. Finch appends the transcript or, for a long recording, the findings from each batch. Place `{{TRANSCRIPT}}` once in the instructions to position this material yourself. **Save template** adds it to **My templates** on this computer. You can edit or delete your copies without changing existing notes.

### Preferences and exports

Use **Settings → Notes** for output language, summary style, format and autosave. Export WAV audio, a TXT transcript or a saved Markdown note from the toolbar. Deleting a recording removes the managed audio, transcript, notes, chats and cached analysis from the library. Exported copies and data already received by a provider are separate.

## Customize the workspace

Open **Settings → Appearance** to choose System, Light or Dark mode. System follows your computer. Choose Compact or Comfortable spacing, then select a reading size for transcript text, notes and chat. Light uses warm paper and green accents. Dark uses charcoal and mint green. The defaults are System, Compact and Default text size.

Search Settings for a term like “tokens”, “certificate” or “folder” to find the matching sections. Changes to General, Appearance, Speakers and Notes save automatically. Your name saves when you leave the field. When you leave a model profile or note template with pending changes, choose **Save**, **Discard** or **Keep editing**.

Go to **Settings → About → Check for updates** to compare your installed version with the latest stable release on GitHub. If a newer version is available, select **View downloads** to open the [official download page](https://finch.x21labs.com/#download) in your browser. Choose your [Mac or Windows installer](quickstart.md#install-a-release) and quit Finch before installing. If the GitHub API is unavailable, Finch checks the GitHub release page. If both checks fail, click the download link in the error message or copy it into your browser.

**About** also links to release notes, source code, documentation and licenses. **Copy diagnostics** copies only the displayed version, platform, language, theme and window size.

## Ask about a recording

Open **Chat** and type a question or pick a suggestion to edit. Press Enter to send or Shift+Enter to add a line. Start with a saved transcript, note or side note, or explicitly attach a draft. Choose a language model profile under **Settings → Language models**. Select the model name beside the send button to switch profiles.

Type `@` to find a saved note from this recording. Filter by title, use the arrow keys and press Enter to attach the note. Press Escape to dismiss the picker. You can attach several notes or remove one with ×. A mention prioritizes that note and leaves other sources in scope. To edit a note, focus it and use the edit action.

The closed Chat selector shows the model name. Open its menu for the server address or visit **Settings → Language models → What Finch sends** for details about notes, title suggestions, Chat and spelling review. Finch selects relevant passages locally and sends them with your question, source metadata and relevant exchanges from this chat in the same source scope. For ambiguous requests the model can use read-only tools to select more passages. Explicitly targeting a draft includes its text. Chat excludes audio and other conversations. Switching providers can send recent history to the new provider.

When more than one source option is available, use **All sources** below the message to choose **Transcript only**, **Notes only** (including side notes and their quotes), or just the current note. To ask about a particular moment, include a timestamp, speaker name or segment ID such as `T12` in your question. Changing scope also changes which exchanges Finch remembers. After edits, Finch checks the current sources again. You can ask why Finch proposed a specific change or refer to a previous decision. Remove note references before switching to a restricted scope that excludes them.

Finch keeps a compact memory of each recording on your device. It updates when you save a transcript, summary or edit. As the conversation continues, Finch brings recently cited passages back into memory for that chat and source scope.

For everyday questions like “What did we talk about?”, Chat starts with this memory. If the answer is missing, the model can search for terms, read nearby passages, look up speakers and timestamps, or ask Finch to count exact occurrences. If the search still falls short, Finch offers to check all selected sources once. Choose **Cancel** for an answer explaining what remains unclear. You can also ask “Go deeper” or “Review it in full.” A brief message lets you know this may take a while.

For decisions, action items, formal meeting summaries and explicit requests for all or every occurrence, Finch automatically reviews the full scope. It may split large recordings into batches.

Search can miss related passages that use different words. Complete reviews and AI notes can send all permitted content in batches. Multiple requests can increase processing time and cost. **Stop** cancels remaining work.

During a full review, Finch can retry one empty batch or an empty final answer once. This can add one billable request per question. Finch can split a batch that exceeds a provider’s context limit and retry a rate-limited batch once. It never restarts a cancelled request or replays a partially streamed answer.

For exact counts, quotes and speaker statistics, Finch asks the model to select the relevant tool. If the call is missing or invalid, Finch tries once more with a structured request. If the model still fails to select the tool, Finch reports the limitation.

If the model stops responding or keeps repeating itself, Finch ends the request so you can retry or switch models.

When the model sends visible reasoning, **Thinking** opens as it streams and folds when the answer starts. Select it to review the text later. Finch saves it locally with the chat and excludes it from follow-up requests, copied answers and note drafts. Models that only return an answer skip this section.

Use **Copy answer** to copy the reply with readable source labels. **Stop** keeps the partial reply visible. **Retry** uses the original sources during this session. If those sources have changed or you restarted Finch, review the question and attach the context again before sending. If a retry also fails, you can still copy the previous partial answer. Incomplete answers stay out of future prompts.

Select **Create note** under a completed reply to open a draft with the question as its title and the reply as Markdown. This makes no new model request. You can preview the draft and go back to Chat without changing the recording. **Save** keeps it immediately. Once you edit it, your usual autosave setting applies. Saving a new note changes the sources for future questions, which can disable links in earlier replies.

### Review AI edits

Open a note and choose **+ → Edit current note** in Chat to attach the note, including any unsaved draft. Describe the changes you want, then review the proposal before applying it.

Choose **+ → Draft a note** in Chat to draft a document. Choose **+ → Recap side notes** to turn annotated moments into a note with citations for decisions, tasks, owners and open questions. You can ask for several side notes in one message, for example “Add a side note at each mention of a launch deadline.”

Review each proposal. **Accept** opens a new draft or updates the focused note according to your autosave preference. **Save side note** explicitly saves that annotation. **Reject** leaves your work alone. Use **Undo** in the confirmation to reverse a change while its target is unchanged. **Insert** places a regular answer at the cursor in an open editor. **Append** adds it at the end.

If you change the target while a reply streams, request a fresh edit. A model may send an ordinary answer instead of a usable edit. Only completed, valid proposals can be applied. After you restart Finch, earlier proposals are available as previews in history. Ask again to edit against current sources.

### Check a citation

For a question like “What did June say about Import?”, name the speaker in **Transcript** first. When Finch finishes answering, hover over a citation or focus it with the keyboard to preview the source.

- Select **Transcript · 00:18** to play from 18 seconds. Switch to **Transcript** to follow the words as the audio plays. Speaker timing can be approximate.
- Select a **Note** citation to read the saved note. A transcript without timing can be previewed but has no playback link.
- If the answer shows **Sources changed**, Finch has disabled the old links. Ask again to use the current transcript and notes.

A model may return plain text such as `[[T1],[T2],[T3]]`. Each `T` number refers to a transcript segment in order, starting at 1. Under **Transcript**, select **All** if a speaker filter is active, then click the corresponding row’s timestamp. An `N` number refers to a saved note and an `S` number refers to a side note. You can also ask the model to cite each source separately, like `[[T1]] [[T2]] [[T3]]`. Check the words yourself before quoting them.

### Manage chat tabs

- Select **+** to start a separate chat. Each tab keeps its own unsent text, note mentions, attachments and source choice. Finch saves the conversation locally when you send your first question. Double-click its tab to rename it.
- Drag tabs to reorder them. Each recording remembers its open saved tabs and active conversation across restarts. Unsent drafts stay in memory while Finch runs. A dot marks a draft.
- Select **×** to close a tab. **History** lists this recording’s saved conversations by recent activity. Search by title and select a result to reopen it. A checkmark identifies open tabs.
- The message list shows the current step while Finch works. You can switch tabs while a reply streams. Follow the progress indicator back to that conversation to stop it. Only one reply can run at a time per recording.
- Use **⋯ → Delete chat** to permanently remove a conversation and its messages. Deletion cannot recall information already sent to a provider.

## Keyboard shortcuts

Open **Settings → Shortcuts** to search the list. With a chat tab focused, press ← or → to switch tabs, Home or End to jump to either end, and Option (macOS) or Alt (Windows) with an arrow to move the tab. Press forward Delete to close it.

| Action | macOS | Windows |
| --- | --- | --- |
| Record | ⌘ N | Ctrl N |
| Import | ⌘ O | Ctrl O |
| Find in the current transcript or note | ⌘ F | Ctrl F |
| Search the library | ⌘ Shift F | Ctrl Shift F |
| Settings | ⌘ , | Ctrl , |
| Toggle Chat | ⌘ J | Ctrl J |
| Save a transcript correction | ⌘ Enter | Ctrl Enter |
| Cancel a transcript correction | Escape | Escape |
| Annotate the focused or playing transcript segment | ⌘ Shift M | Ctrl Shift M |
| Save a note or side note | ⌘ S | Ctrl S |
| Switch between Edit and View | ⌘ Shift E | Ctrl Shift E |
| Enlarge or shrink note text | ⌘ + / − | Ctrl + / − |
| Reset note text size | ⌘ 0 | Ctrl 0 |

Outside interactive controls, press Space to play or pause and the left or right arrow to skip 15 seconds.
