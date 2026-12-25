# Desktop module map

Paths are relative to the repository root. Start with the [architecture](architecture.md) for the job lifecycle and storage rules.

## React client

| Area | Files |
| --- | --- |
| Window, library, selection and job events | [main.tsx](../src/desktop/main.tsx), [api.ts](../src/desktop/api.ts) |
| Recording, import, edits and playback | [Capture.tsx](../src/desktop/Capture.tsx), [FloatingRecorder.tsx](../src/desktop/FloatingRecorder.tsx), [RecorderControls.tsx](../src/desktop/RecorderControls.tsx), [Player.tsx](../src/desktop/Player.tsx) |
| Progress, transcript preview and speaker filters | [Progress.tsx](../src/desktop/Progress.tsx), [Transcript.tsx](../src/desktop/Transcript.tsx) |
| Timestamped annotations and export | [SideNotes.tsx](../src/desktop/SideNotes.tsx), [side_notes.rs](../src-tauri/src/store/side_notes.rs) |
| Settings, profiles and voice enrollment | [Settings.tsx](../src/desktop/Settings.tsx), [Profiles.tsx](../src/desktop/Profiles.tsx), [ModelGuide.tsx](../src/desktop/ModelGuide.tsx), [Voices.tsx](../src/desktop/Voices.tsx) |
| Notes and Markdown editing | [Notes.tsx](../src/desktop/Notes.tsx), [MdxEditorCore.tsx](../src/components/documents/MdxEditorCore.tsx) |
| Shared controls and appearance | [controls.tsx](../src/desktop/controls.tsx), [style.css](../src/desktop/style.css) |

## Rust core

| File | Responsibility |
| --- | --- |
| [main.rs](../src-tauri/src/main.rs) | Tauri setup, command registration and recording and note mutations |
| [store.rs](../src-tauri/src/store.rs) | Serialized types, SQLite transactions, caches and recovery |
| [desktop.rs](../src-tauri/src/desktop.rs) | Fixed external destinations and manual release check for [About](../src/desktop/About.tsx) |
| [folders.rs](../src-tauri/src/folders.rs) | Library selection, startup recovery and media access for [Storage settings](../src/desktop/FolderSettings.tsx) |
| [floating.rs](../src-tauri/src/floating.rs) | Floating recorder window, position and handoff to review |
| [capture.rs](../src-tauri/src/capture.rs), [tap.m](../src-tauri/src/tap.m) | Microphone capture, WASAPI loopback and the macOS Core Audio tap |
| [media.rs](../src-tauri/src/media.rs) | FFmpeg operations, staged audio, imports, edits and exports |
| [profiles.rs](../src-tauri/src/profiles.rs) | Profile validation, selection, migration and credential management |
| [providers.rs](../src-tauri/src/providers.rs) | HTTP formats, limits, retries, connection tests, job lifecycle and [note prompts](../src-tauri/prompts/) |
| [providers/context.rs](../src-tauri/src/providers/context.rs) | Model limit discovery and request token budgets |
| [providers/review.rs](../src-tauri/src/providers/review.rs) | Chat review and shared transcript splitting |
| [providers/notes.rs](../src-tauri/src/providers/notes.rs) | Template-aware extraction, bounded consolidation, section writing and recovery |
| [store/note_runs.rs](../src-tauri/src/store/note_runs.rs) | SQLite checkpoints for interrupted note jobs |
| [providers/pipeline.rs](../src-tauri/src/providers/pipeline.rs) | Chunk planning, orchestration, ordered previews, checkpoint reuse and timings |
| [alignment.rs](../src-tauri/src/alignment.rs) | Qwen output cleanup, response timing, speaker overlap and estimated splits |
| [speakers.rs](../src-tauri/src/speakers.rs) | Local segmentation, clustering, enrollment, voice matching and WAV slicing |

[templates.rs](../src-tauri/src/templates.rs) exposes the bundled prompts, persists custom instructions and inserts the transcript. [Templates.tsx](../src/desktop/Templates.tsx) provides preview, editing and selection.

## Recording chat

[Chat.tsx](../src/desktop/Chat.tsx) renders messages and citations with [shadcn/ui components](../src/components/ui/). [ChatWorkspace.tsx](../src/desktop/ChatWorkspace.tsx) renders open tabs and searchable history. [chatTabs.ts](../src/desktop/chatTabs.ts) restores tab order and selection. [chatSession.ts](../src/desktop/chatSession.ts) manages drafts and streamed replies. [ChatPrompt.tsx](../src/desktop/ChatPrompt.tsx) handles note references and read activity.

[Assistant.tsx](../src/desktop/Assistant.tsx) connects the sidebar to the current editor. [proposals.ts](../src/desktop/proposals.ts) validates changes before [ChangeReview.tsx](../src/desktop/ChangeReview.tsx) offers them for review.

[providers/chat.rs](../src-tauri/src/providers/chat.rs) scopes each turn and streams replies. [store/chat.rs](../src-tauri/src/store/chat.rs) owns the conversation tables and source revisions. [store/digest.rs](../src-tauri/src/store/digest.rs) builds compact recording memory. [memory.rs](../src-tauri/src/providers/chat/memory.rs) selects current passages and relevant exchanges from the same scope.

[agent.rs](../src-tauri/src/providers/chat/agent.rs) routes requests to focused answers, tool-assisted conversations or full reviews. [session.rs](../src-tauri/src/providers/chat/session.rs) runs the model loop. The [tool registry](../src-tauri/src/providers/chat/tools/registry.rs) filters and validates calls, and the [executor](../src-tauri/src/providers/chat/tools/executor.rs) manages reads against the [recording index](../src-tauri/src/providers/chat/library.rs). [progress.rs](../src-tauri/src/providers/chat/progress.rs) checks for stalled responses.

## Packaging

[tauri.conf.json](../src-tauri/tauri.conf.json) defines the window, asset scope, bundle resources and FFmpeg sidecar. [sidecar.mjs](../scripts/sidecar.mjs) stages FFmpeg and checks the [model manifest](../src-tauri/models/manifest.json). [build.rs](../src-tauri/build.rs) compiles the macOS capture bridge. See [build and test](quickstart.md#build-and-test).
