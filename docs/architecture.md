# Desktop architecture

Finch is a Tauri 2 application. Vite bundles a React client. The webview calls Rust through the [typed command map](../src/desktop/api.ts). Rust owns the library, audio devices, model runtime, credential access and outbound API requests. See the [module map](modules.md) for entry points.

## From capture to playback

1. A dedicated thread opens only the selected sources. CPAL captures the microphone. System audio uses a Core Audio process tap on macOS or WASAPI loopback on Windows. Muted inputs write silence to their temporary WAV tracks. Pausing freezes the capture timeline for all sources. Each track rolls over after 30 minutes. The backend normalizes parts and joins their PCM payloads before mixing.
2. **Minimize** opens a separate always-on-top Tauri window. Rust updates the timer from the same capture session and monitors the six-hour limit while the main webview is minimized. The main window owns the unsaved preview. The timer position is stored locally in `recorder-position.json` in the application data directory.
3. A bundled FFmpeg executable handles mixing, imports and edits. The managed audio format is 16 kHz mono PCM16 WAV. The desktop stores previews in `staging/` and saved files in `audio/` inside the active library.
4. The webview plays audio through Tauri's asset protocol, scoped to those two directories. TanStack Query loads the library list, selected recording and preferences separately.

## From request to transcript

Rust checks that the profile supplied by the UI still matches the active saved profile. Each recording admits one job at a time. Transcription, Chat and note generation share four remote request slots and one loopback slot across recordings. One local speaker inference pass can run at a time.

- **Fast** plans contiguous WAV spans of up to 30 seconds. It looks for a quiet 100 ms window in the final two seconds before a cut. The uploader copies PCM samples into each WAV without re-encoding. Speaker analysis runs alongside speech recognition.
- **Precise** uses the detected local turns as request boundaries. Without local speakers, it uses 12-minute spans. [Mode comparison](long-audio.md)
- **Progress** travels through `job-progress` events carrying recording ID, job state, segments and a replacement flag. Results can arrive out of order. The UI appends only contiguous text. When Fast speaker analysis catches up, the backend sends a relabeled replacement preview. Running progress is capped at 99%.
- **Completion** commits the final transcript, job state, history entry and checkpoint cleanup in one SQLite transaction. A `job-update` event refreshes the relevant queries. Cancellation discards the job’s speech chunks or template checkpoints and suppresses late callbacks even if native inference is still finishing. Completed speaker analysis remains reusable. Startup marks interrupted jobs failed so the user can explicitly retry.

## Storage and recovery

The default library lives in Tauri’s application data directory for `com.cyborgoat.finch`. A small `data-folder.json` file there records the [selected library](quickstart.md#choose-a-data-folder). A separate `recent-libraries.json` stores up to five previous custom library paths. Switching validates the destination and restarts Finch. An empty destination can start fresh or take an independent copy. Migration uses SQLite backup and copies referenced WAV files into a temporary directory under the destination lock. It clears credential references on the copy, verifies the database, then publishes the audio and database before changing the startup path. Existing libraries are opened without merging. Each library holds an exclusive file lock during use. On open, Finch removes abandoned `finch-preview-<uuid>.wav` files in its staging folder. Older previews without this prefix are left alone.

The local `library.sqlite` database includes these tables.

| Table | Contents and lifetime |
| --- | --- |
| `prefs` | Appearance, language and note preferences, custom templates and ordered speech and language model profile lists. The first entry in each list is active. |
| `library` | Recording metadata, audio reference, saved transcript, notes, timestamped side notes and latest job. A failed run preserves the saved result. |
| `recording_memory` | Bounded transcript and note excerpts keyed by recording and source revision. Deleted with the recording. |
| `chat_threads` | Named conversations owned by a recording |
| `chat_messages` | Question and answer pairs with saved note references (stable IDs and titles), separate provider-supplied thinking, inline source identifiers, source digest, model, time and completion status |
| `history` | Finished job snapshots, including available [timings](performance.md). Deleting a recording clears its history. |
| `analysis` | Local speaker turns keyed by recording, audio revision, model manifest, analysis shift, matching preference, display name and language. Renames update cached labels. Replacing or removing a voiceprint invalidates the cache. |
| `note_runs` | Generation identity and planning limits for each recording and template. |
| `note_steps` | Completed answers, limit signals and budget observations keyed by stage, position and request digest. Removed with the parent run. |
| `note_findings` | Source findings retained for each condensed note until the note or recording is deleted. |
| `chunks` | Completed transcript fragments for interrupted jobs. A retry checks the audio revision, model and profile configuration, local labeling, part count and time boundaries before reuse. A successful speech job clears its checkpoints. |

Replacing audio or deleting a recording clears processing checkpoints. Treat the library directory as private. It contains audio, notes, transcripts and possibly partial results.

## Models and credentials

The bundled speaker models run through a statically linked sherpa-onnx runtime. The diarizer uses half the available parallelism, limited to one through four threads. Fast and Precise use window shift ratios of 0.3 and 0.1 respectively. Long recordings use 15-minute windows with up to ten seconds of extra audio at each end. Turns are clipped to the window, and confident speaker embeddings are matched across windows. Idle engines are released after about 15 minutes. See [speaker analysis and model upgrades](diarization.md).

API keys and the optional model-tagged personal embedding use macOS Keychain or Windows Credential Manager. Rust checks the saved URL before reusing a key. The open library caches authorized API keys in memory by category, profile, URL and credential ID. Replacing or removing a key evicts the old entry. Unsaved test keys never enter this cache. Loopback endpoints bypass system proxies. Speech requests carry WAV audio. AI note requests use the saved transcript, relevant preferences and the selected built-in or custom template. See [API setup](quickstart.md) and [voiceprint privacy](voiceprint-profiles.md).

## Recording chat

The webview stores the ordered list of open chat IDs and active ID in local storage per recording. On restore, Finch checks those IDs against the recording’s SQLite threads. A new chat and its first question commit in one transaction, using the first request ID as the thread ID. Closing a tab keeps its chat in SQLite. Deleting a recording clears its tab state. Each unsaved tab has a temporary ID in the in-memory query cache. The first committed turn replaces only that ID. Drafts, source choices, attachments and retry context stay in memory.

Model settings describe the data sent to each service. The composer shows the active destination. Rust checks the active profile and loads the saved transcript, nonempty notes, side notes and current conversation from SQLite.

Finch uses an offline o200k token estimate to budget the input and reply against the selected context window and any lower model limit. While fitting input and recent history, Finch reserves up to 8,192 tokens for a reply, bounded by the configured maximum and a quarter of the window. Auto uses reported model limits. Compact Chat turns use saved or cached limits immediately. When Auto has no context limit, these turns assume 32,768 tokens without making a metadata request. Other requests can discover limits on first use and cache them by profile for the session. If discovery fails, the general context estimate is 262,144 tokens. Tool-enabled Chat defaults to an 8,192-token reply ceiling. For direct replies without a reported or explicit output ceiling, OpenAI-compatible requests omit the limit and Anthropic requests use 8,192. Finch clamps output ceilings to the space remaining after input. The provider can count differently.

Every Chat turn uses the selected language model. Standalone greetings and thanks skip recording memory, history, tool schemas and limit discovery. They use a short streaming prompt with a 20-second deadline and stay out of the evidence history. Interactive Chat requests time out after 60 seconds waiting for a provider slot and headers, or 60 seconds without stream progress. Keep-alives do not count as progress. During a tool-enabled turn, each streamed step must produce answer text or tool activity within 60 seconds. Reasoning alone cannot extend that deadline. Finch also stops long exact repetitions in streamed reasoning. These limits do not time the user’s review decision or an entire batch job.

The model can answer directly from compact evidence or call local tools using OpenAI or Anthropic messages. Providers that reject tools get a constrained JSON protocol. Finch validates each call against the tools available at that step. The initial request offers search, passage lookup and tools relevant to the task. The model can answer immediately or request up to four independent reads. It can refine the search once if a gap remains. A batch containing only invalid calls or repeated evidence ends retrieval early. The final step has no read tools. A turn reuses its immutable source snapshot and limits new evidence to 8,192 estimated tokens. Exact counts use non-overlapping, case-insensitive literal matches. Speaking time sums nonnegative segment durations by label. Search also recognizes spelling variants. Quick spelling checks use the transcript index, keeping correction proposals subject to approval. Find variants remains independent of Chat.

The [tool registry](../src-tauri/src/providers/chat/tools/registry.rs) builds one set of definitions for native and structured calls. Each [tool](../src-tauri/src/providers/chat/tools/mod.rs) pairs its schema with a typed handler and policy. Add local reads in [retrieval.rs](../src-tauri/src/providers/chat/tools/retrieval.rs) and conversation or review actions in [actions.rs](../src-tauri/src/providers/chat/tools/actions.rs). The turn context limits which definitions the model sees. The same filtered registry validates all calls in a batch before dispatch.

The [executor](../src-tauri/src/providers/chat/tools/executor.rs) builds the scoped library on the first source read, runs independent lookups concurrently and applies the evidence budget in request order. Duplicate calls reuse compact results and the IDs of passages already sent. This cache lives for one turn. Dropping a pending batch aborts queued jobs and signals active scans to stop. Spelling, proposals and review confirmation each run alone. The Chat session handles provider messages, model-assisted spelling review and synthesis.

The recording stores compact local memory when a transcript or summary is saved. Finch checks it before starting a summary job and builds it on demand for older recordings. The extractive pass selects up to 24 transcript passages from across the timeline, favoring decisions, dates and commitments. It also retains bounded excerpts from six notes and eight annotations. It requires no provider request. The source revision is checked at use time.

On each ordinary question, Finch brings back recently cited passages from up to 16 completed turns in the same thread, scope and revision. The citations point to current source text. This keeps private conversations isolated while letting the working memory evolve with the discussion. It uses up to 2,048 estimated evidence tokens for targeted questions and 4,096 for an overview, within the model budget and 15% headroom.

A memory miss on a recording question calls for targeted retrieval. Conversation and rephrasing can proceed without a source lookup, even when memory is empty. Only after a source lookup can the model request one confirmation to expand the search. Declining sends the model back to the available evidence to explain what is missing. Approval rechecks the source revision and active profile and preserves the original scope. Stopping the turn invalidates its pending confirmation.

Requests for the full set of decisions, action items, formal summaries and explicit exhaustive reviews bypass sampling. A follow-up about one decision can use targeted retrieval. Chat packs up to 32,768 tokens per review batch. A single batch goes straight to the answer. Larger reviews extract and consolidate findings in source order. Full spelling reviews use batches of up to 8,192 input tokens and validate every correction locally before publishing. Both paths allow up to four concurrent remote requests and one loopback request. Cancellation drops in-flight work. A rejected context can trigger smaller batches. A rate-limited batch can retry once. One empty review or final answer can retry per turn. Only the final answer streams into Chat.

SQLite stores the effective scope, coverage, citation anchors and proposal decisions. Up to eight relevant completed exchanges within a 4,096-token history budget can inform a follow-up. Legacy turns without scope metadata and private drafts stay out of history. After a revision change Finch rechecks resolvable anchors against the current snapshot. Only the relevant proposal and decision can be supplied as historical context. Earlier citations remain disabled in the UI. Chat sends no audio.

AI notes use a separate Rust pipeline. The review pass keeps spoken text in order with speaker labels. Chat handles source IDs and playback timestamps. The planner counts rendered prompts, reserves output (capped at 8,192 for batch sizing) and framing, and leaves 15% headroom with a minimum of 256 tokens. An undiscovered context window defaults to 32,768 tokens for new runs (existing saved runs keep their recorded boundary). Reported prompt usage on prompts of at least 512 estimated tokens can increase the local token estimate after subtracting fixed framing overhead. Context rejections reduce the effective request window. Each consolidation pass repacks measured findings and bounds verbose responses locally. English and Chinese cues prioritize decisions, commitments and corrections.

Within transcript review and each consolidation pass, Finch starts up to four independent batches immediately on remote models. Loopback models process one at a time. Each completion frees a slot for the next batch. Progress counts completed batches, and the next pass receives their findings in transcript order. Cancellation drops pending requests. Each checkpoint records the budget used to split that batch so later changes to the shared token estimate do not invalidate completed work.

HTTP 429 pauses new requests for the affected note job. Finch honors `Retry-After` in seconds or as an HTTP date and waits two seconds if the header is missing or invalid. It halves the job’s concurrency down to a minimum of one and retries the affected batch once within its request budget. The lower limit applies through final writing. Requests already in flight can finish during the pause.

Meeting summaries use the same localized style instructions for preview, direct writing and writing from findings. The opening paragraph guides extraction and consolidation. Layout and bullet or paragraph formatting apply to the final writing step. The planner uses these token targets, subject to context and output limits.

| Style | Extraction per batch | Consolidation per group | Evidence for final writing |
|---|---:|---:|---:|
| Concise | 180 | 240 | 1,536 |
| Balanced | 400 | 600 | 4,096 |
| Detailed | 800 | 1,200 | 8,192 |

Each style plans a single final request. Detailed also prioritizes explanations and trade-offs during local compression. Recovery signatures retain the original meeting template identity and writing preferences so saved drafts remain usable. Each step checks the actual rendered prompt before reusing a cached result.

Each built-in template has English and Simplified Chinese instructions. The first paragraph defines which facts to keep during review. The final writer also receives the formatting instructions. Every stage, including automatic compaction, requests the selected note language. Only generated model output passes through Markdown normalization. Saving edits and exporting Markdown preserve the note body as supplied.

Finch allows up to five requests per original batch and up to five for final writing, with a maximum of three subdivision levels. A plain empty answer can trigger one streaming retry per job. Context rejections, reasoning-only responses and length stops trigger smaller requests. Checkpoints retain the limit signal, budget observations and completed answers. They exclude reasoning and cut-off text. Resume replays matching decisions and checks the audio, transcript, task, profile and generation version.

When size recovery is exhausted, review uses local excerpts with a coverage flag, consolidation selects existing findings, and final writing saves a condensed note. Inserting that note, preserving its findings in `note_findings` and clearing temporary steps share a transaction. Refinement validates the source and task and creates a separate note. Removing the note deletes the retained findings. Other provider failures during final writing preserve the existing recovery draft workflow.

A Chat timestamp mention binds one saved turn to the request. The focused request excludes audio, annotations and messages from other scopes. A complete turn can yield a plain-text `transcript` proposal. The existing `T1` style of target still writes a side note. Manual edits and accepted corrections share `edit_transcript`, which checks the audio identity, original segment and correction revision before updating the transcript, linked quotations and generation checkpoints in a single transaction. The optional correction revision is absent on untouched transcripts, preserving existing chat hashes.

Chat can include an explicit draft for the current request. The client validates proposed Markdown changes after a complete response and retains the original targets in memory for comparison at acceptance. The model has no write access. Approved note edits use the editor draft. Explicit side-note saves check the prior annotation or transcript row inside a database transaction. Reopening a conversation after restart allows previewing past proposals without replaying writes.

One request per recording can stream through its own Tauri channel. Typed events separate the start signal, read activity, thinking and answer text. Finch recognizes OpenAI-compatible reasoning fields, Anthropic thinking blocks and leading `<think>` tags. Only the question and answer enter future conversation history sent to the model. Chat cancellation is independent of transcription and note generation. The stream reader processes the last buffered event even without a trailing newline. It accepts explicit successful stop reasons or a stream terminator. A disconnect alone leaves an incomplete reply. Retrying keeps the previous partial answer until a complete replacement commits. Stopped replies retain partial text. On startup, unfinished questions are marked interrupted and can be retried. Deleting a recording cascades to its chats and messages.
