# Desktop architecture

Finch is a Tauri 2 application. Vite bundles a React client. The webview calls Rust through the [typed command map](../src/desktop/api.ts). Rust owns the library, audio devices, model runtime, credential access and outbound API requests. See the [module map](modules.md) for entry points.

## From capture to playback

1. A dedicated thread opens only the selected sources. CPAL captures the microphone. System audio uses a Core Audio process tap on macOS or WASAPI loopback on Windows. Muted inputs write silence to their temporary WAV tracks. Pausing freezes the capture timeline for all sources.
2. **Minimize** opens a separate always-on-top Tauri window. Rust updates the timer from the same capture session and monitors the two-hour limit while the main webview is minimized. The main window owns the unsaved preview. The timer position is stored locally in `recorder-position.json` in the application data directory.
3. A bundled FFmpeg executable handles mixing, imports and edits. The managed audio format is 16 kHz mono PCM16 WAV. The desktop stores previews in `staging/` and saved files in `audio/` inside the active library.
4. The webview plays audio through Tauri's asset protocol, scoped to those two directories. TanStack Query loads the library list, selected recording and preferences separately.

## From request to transcript

Rust checks that the profile supplied by the UI still matches the active saved profile. Each recording admits one job at a time. Different recordings can run concurrently within shared limits of four remote speech requests, one loopback speech request and one local speaker inference pass.

- **Fast** plans contiguous WAV spans of up to 30 seconds. It looks for a quiet 100 ms window in the final two seconds before a cut. The uploader copies PCM samples into each WAV without re-encoding. Speaker analysis runs alongside speech recognition.
- **Precise** uses the detected local turns as request boundaries. Without local speakers, it uses 12-minute spans. [Mode comparison](long-audio.md)
- **Progress** travels through `job-progress` events carrying recording ID, job state, segments and a replacement flag. Results can arrive out of order. The UI appends only contiguous text. When Fast speaker analysis catches up, the backend sends a relabeled replacement preview. Running progress is capped at 99%.
- **Completion** commits the final transcript, job state, history entry and checkpoint cleanup in one SQLite transaction. A `job-update` event refreshes the relevant queries. On cancellation, late callbacks are suppressed even if native inference is still finishing. Startup marks interrupted jobs failed so the user can explicitly retry.

## Storage and recovery

The default library lives in Tauri’s application data directory for `com.cyborgoat.finch`. A small `data-folder.json` file there records the [selected library](quickstart.md#choose-a-data-folder). A separate `recent-libraries.json` stores up to five previous custom library paths. Switching validates the destination and restarts Finch. An empty destination can start fresh or take an independent copy. Migration uses SQLite backup and copies referenced WAV files into a temporary directory under the destination lock. It clears credential references on the copy, verifies the database, then publishes the audio and database before changing the startup path. Existing libraries are opened without merging. Each library holds an exclusive file lock during use. On open, Finch removes abandoned `finch-preview-<uuid>.wav` files in its staging folder. Older previews without this prefix are left alone.

The local `library.sqlite` database contains seven tables.

| Table | Contents and lifetime |
| --- | --- |
| `prefs` | Appearance, language and note preferences, custom templates and ordered speech and language model profile lists. The first entry in each list is active. |
| `library` | Recording metadata, audio reference, saved transcript, notes, timestamped side notes and latest job. A failed run preserves the saved result. |
| `chat_threads` | Named conversations owned by a recording |
| `chat_messages` | Question and answer pairs with saved note references (stable IDs and titles), separate provider-supplied thinking, inline source identifiers, source digest, model, time and completion status |
| `history` | Finished job snapshots, including available [timings](performance.md). Deleting a recording clears its history. |
| `analysis` | Local speaker turns keyed by recording, audio revision, model manifest, analysis shift, matching preference, display name and language. Renames update cached labels. Replacing or removing a voiceprint invalidates the cache. |
| `chunks` | Completed transcript fragments for interrupted jobs. A retry checks the audio revision, model and profile configuration, local labeling, part count and time boundaries before reuse. A successful speech job clears its checkpoints. |

Replacing audio or deleting a recording clears both processing caches. Treat the library directory as private. It contains audio, notes, transcripts and possibly partial results.

## Models and credentials

The bundled speaker models run through a statically linked sherpa-onnx runtime. The diarizer uses half the available parallelism, limited to one through four threads. Fast and Precise use window shift ratios of 0.3 and 0.1 respectively. Idle engines are released after about 15 minutes. See [speaker analysis and model upgrades](diarization.md).

API keys and the optional model-tagged personal embedding use macOS Keychain or Windows Credential Manager. Rust checks the saved URL before reusing a key. The open library caches authorized API keys in memory by category, profile, URL and credential ID. Replacing or removing a key evicts the old entry. Unsaved test keys never enter this cache. Loopback endpoints bypass system proxies. Speech requests carry WAV audio. AI note requests use the saved transcript, relevant preferences and the selected built-in or custom template. See [API setup](quickstart.md) and [voiceprint privacy](voiceprint-profiles.md).

## Recording chat

The webview stores the ordered list of open chat IDs and active ID in local storage per recording. On restore, Finch checks those IDs against the recording’s SQLite threads. A new chat and its first question commit in one transaction, using the first request ID as the thread ID. Closing a tab keeps its chat in SQLite. Deleting a recording clears its tab state. Each unsaved tab has a temporary ID in the in-memory query cache. The first committed turn replaces only that ID. Drafts, source choices, attachments and retry context stay in memory.

Model settings describe the data sent to each service. The composer shows the active destination. Rust checks the active profile and loads the saved transcript, nonempty notes, side notes and current conversation from SQLite.

Finch uses an offline o200k token estimate to budget the input and reply against the selected context window and any lower model limit. While fitting input and recent history, Finch reserves up to 4,096 tokens for a reply, bounded by the configured maximum and a quarter of the window. Auto uses reported model limits. Unknown limits are checked on first use and cached by profile for the session. If detection fails, the context estimate is 262,144 tokens. For final replies without a reported or explicit output ceiling, OpenAI-compatible requests omit the limit and Anthropic requests use 4,096. Finch clamps output ceilings to the space remaining after input. The provider can count differently.

The Rust agent indexes the scoped snapshot locally. Native OpenAI and Anthropic tool calls select pages of up to about 2,048 tokens. Each selection request counts tool schemas and drops older whole call/result pairs as needed. Selection stops after eight rounds or repeated reads. Finch reads explicitly focused transcript segments directly. Empty or malformed tool requests preserve earlier reads and use scoped local search when needed. Search recognizes segment IDs, timestamps and speakers. Tool selection and review batches allow up to 4,096 output tokens within the configured limits.

A turn can retry one empty review batch or empty final response. The final retry uses the same evidence without streaming. Only the final answer streams to the composer. Narrowed scopes exclude history. Stable note IDs resolve to revision-specific citation numbers at send time.

Comprehensive reviews and long template jobs extract findings from sequential batches, then consolidate them in bounded groups before final synthesis. Chat review results and tool activity stay in memory. The model receives no audio. A SHA-256 digest of the audio identity, transcript, notes and any side notes prevents old references from resolving against changed material.

AI summaries and templates share one empty-response retry across review and final writing. The final retry uses the streaming transport with the same evidence. If final writing fails after a completed multi-batch review, Finch saves the consolidated findings as a recovery note in the same transaction as the failed job. That job references the note ID and a digest of the audio identity, transcript, rendered task and findings. An explicit final-only retry checks the digest before using the saved findings. Starting a new job leaves the recovery note in the library.

Chat can include an explicit draft or selection for the current request. The client validates proposed Markdown changes after a complete response and retains the original targets in memory for comparison at acceptance. The model has no write access. Approved note edits use the editor draft. Explicit side-note saves check the prior annotation or transcript row inside a database transaction. Reopening a conversation after restart allows previewing past proposals without replaying writes.

One request per recording can stream through its own Tauri channel. Typed events separate the start signal, read activity, thinking and answer text. Finch recognizes OpenAI-compatible reasoning fields, Anthropic thinking blocks and leading `<think>` tags. Only the question and answer enter future conversation history sent to the model. Chat cancellation is independent of transcription and note generation. The stream reader processes the last buffered event even without a trailing newline. It accepts explicit successful stop reasons or a stream terminator. A disconnect alone leaves an incomplete reply. Retrying keeps the previous partial answer until a complete replacement commits. Stopped replies retain partial text. On startup, unfinished questions are marked interrupted and can be retried. Deleting a recording cascades to its chats and messages.
