# Finch desktop documentation

English · [简体中文](zh-CN/README.md)

Finch runs on macOS and Windows. Recording, playback, editing, manual notes and speaker identification work offline. Transcription uses a speech API. Generated notes and Chat share the language model you choose.

## Using Finch

| I want to… | Guide |
| --- | --- |
| Download the correct build for my computer | [Install a release](quickstart.md#install-a-release) |
| Run transcription, notes and chat locally | [Offline setup with Ollama](local-ollama.md) |
| Run the app, connect OpenRouter or Ollama, or fix a failed connection test | [Setup and API profiles](quickstart.md) |
| Record while working in another app | [Use the floating timer](features.md#record-or-import) |
| Move a library or start fresh | [Choose a data folder](quickstart.md#choose-a-data-folder) |
| Import names and alternate spellings in bulk | [Import vocabulary from a file](features.md#import-vocabulary-from-a-file) |
| Add a note to a transcript segment | [Side notes](features.md#annotate-a-recording) |
| Review a suggested rewrite or create a recap | [Review AI edits](features.md#review-ai-edits) |
| Check a speaker’s words or export a note | [Review a meeting](features.md#review-a-meeting) · [Write and export](features.md#write-and-export) |
| Change the theme, spacing or reading size | [Customize the workspace](features.md#customize-the-workspace) |
| Find a shortcut for macOS or Windows | [Keyboard shortcuts](features.md#keyboard-shortcuts) |
| Ask a question and check the answer against audio or notes | [Chat with a recording](features.md#ask-about-a-recording) |
| Follow a timestamp or understand a plain-text reference | [Check a citation](features.md#check-a-citation) |
| Reopen a closed conversation | [Chat tabs and History](features.md#manage-chat-tabs) |
| Choose Fast or Precise, interpret progress or retry a job | [Long recordings](long-audio.md) |
| Identify speakers during transcription or understand estimated turn boundaries | [Speaker separation](diarization.md) |
| Label my own turns or remove my enrollment | [Personal voiceprint](voiceprint-profiles.md) |

## Developing Finch

- [Run and deploy the product website](website.md)
- [Build and package the desktop app](quickstart.md#build-and-test)
- [Publish a version through GitHub Actions](releases.md)
- [Follow a recording through the desktop architecture](architecture.md)
- [Find the responsible Rust module or React component](modules.md)
- [Reproduce the performance measurements](performance.md)
- [Update the bundled speaker models](diarization.md#updating-the-models)
