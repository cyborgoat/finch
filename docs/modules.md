# Desktop module map

Paths are relative to [frontend](../frontend/). Start with the [architecture](architecture.md) for the job lifecycle and storage rules.

## React client

| Area | Files |
| --- | --- |
| Window, library, selection and job events | [main.tsx](../frontend/src/desktop/main.tsx), [api.ts](../frontend/src/desktop/api.ts) |
| Recording, import, edits and playback | [Capture.tsx](../frontend/src/desktop/Capture.tsx), [Player.tsx](../frontend/src/desktop/Player.tsx) |
| Progress, transcript preview and speaker filters | [Progress.tsx](../frontend/src/desktop/Progress.tsx), [Transcript.tsx](../frontend/src/desktop/Transcript.tsx) |
| Settings, profiles and voice enrollment | [Settings.tsx](../frontend/src/desktop/Settings.tsx), [Profiles.tsx](../frontend/src/desktop/Profiles.tsx), [Voices.tsx](../frontend/src/desktop/Voices.tsx) |
| Notes and Markdown editing | [Notes.tsx](../frontend/src/desktop/Notes.tsx), [MdxEditorCore.tsx](../frontend/src/components/documents/MdxEditorCore.tsx) |
| Shared controls and appearance | [controls.tsx](../frontend/src/desktop/controls.tsx), [style.css](../frontend/src/desktop/style.css) |

## Rust core

| File | Responsibility |
| --- | --- |
| [main.rs](../frontend/src-tauri/src/main.rs) | Tauri setup, command registration and recording and note mutations |
| [store.rs](../frontend/src-tauri/src/store.rs) | Serialized types, SQLite transactions, caches and recovery |
| [capture.rs](../frontend/src-tauri/src/capture.rs), [tap.m](../frontend/src-tauri/src/tap.m) | Microphone capture, WASAPI loopback and the macOS Core Audio tap |
| [media.rs](../frontend/src-tauri/src/media.rs) | FFmpeg operations, staged audio, imports, edits and exports |
| [profiles.rs](../frontend/src-tauri/src/profiles.rs) | Profile validation, selection, migration and credential management |
| [providers.rs](../frontend/src-tauri/src/providers.rs) | HTTP formats, limits, retries, connection tests, job lifecycle and [note prompts](../frontend/src-tauri/prompts/) |
| [providers/pipeline.rs](../frontend/src-tauri/src/providers/pipeline.rs) | Chunk planning, orchestration, ordered previews, checkpoint reuse and timings |
| [alignment.rs](../frontend/src-tauri/src/alignment.rs) | Qwen output cleanup, response timing, speaker overlap and estimated splits |
| [speakers.rs](../frontend/src-tauri/src/speakers.rs) | Local segmentation, clustering, enrollment, voice matching and WAV slicing |

[templates.rs](../frontend/src-tauri/src/templates.rs) exposes the bundled prompts, persists custom instructions and inserts the transcript. [Templates.tsx](../frontend/src/desktop/Templates.tsx) provides preview, editing and selection.

## Packaging

[tauri.conf.json](../frontend/src-tauri/tauri.conf.json) defines the window, asset scope, bundle resources and FFmpeg sidecar. [sidecar.mjs](../frontend/scripts/sidecar.mjs) stages FFmpeg and checks the [model manifest](../frontend/src-tauri/models/manifest.json). [build.rs](../frontend/src-tauri/build.rs) compiles the macOS capture bridge. See [build and test](quickstart.md#build-and-test).
