# Finch desktop architecture

The React entry point lives in `frontend/src/desktop`. Vite bundles a static client. TanStack Query fetches recording summaries, individual recordings, and preferences through the typed command map in `api.ts`. Tauri events invalidate affected queries as jobs progress. The editor and keyboard helpers are shared with the earlier interface.

The Tauri application in `frontend/src-tauri` owns the following services.

- **Storage** uses SQLite in the app data directory. The library stores recording metadata, transcript, associated notes, and last job. Completed job metadata is retained separately. Audio files live in the audio directory. A staging directory holds previews until saved or discarded.
- **Capture** runs CPAL on a dedicated thread. A Core Audio process tap on macOS or WASAPI loopback on Windows supplies optional system audio. FFmpeg mixes tracks and normalizes imported audio. A scoped asset protocol serves playback.
- **Speakers** runs the bundled segmentation and embedding models through a statically linked sherpa-onnx runtime. The app serializes local inference to bound memory. Enrollment stores a model-tagged normalized embedding in the system credential store. See [speaker models](diarization.md).
- **Profiles** are stored in two ordered lists in SQLite, one for speech and one for AI notes. The first entry is active. The native credential store holds a separate secret for each keyed profile. Existing connections keep their original credential address until key rotation. Rust checks the saved profile and URL before reusing a key and verifies the confirmed active profile when starting a request.
- **Providers** handle authenticated requests in Rust. With local diarization enabled, speakers.rs analyzes the entire recording and the speech API receives individual turns, capped at 720 seconds. Without local analysis, requests split normalized WAV files at 720 seconds, about 23 MB per chunk. The adapter offsets segment times and scopes speaker names to each response. The four prompt templates are compiled into the binary.
- **Jobs** run asynchronously with one active request sequence per recording. Cancellation drops the outstanding operation. Results are committed on success. Startup marks interrupted jobs failed for explicit retry.

The desktop app does not load the old web routes, Python server, Huey worker, legacy SQLite files, or .env credentials.
