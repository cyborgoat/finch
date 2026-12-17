# Finch desktop documentation

Finch runs on macOS and Windows. Recording, playback, editing, manual notes and speaker identification work offline. Transcription and generated notes each use a separately configured API.

## Using Finch

| I want to… | Guide |
| --- | --- |
| Download the correct build for my computer | [Install a release](quickstart.md#install-a-release) |
| Keep speech recognition and AI notes on my computer | [Offline setup with Ollama](local-ollama.md) |
| Run the app, connect OpenRouter or Ollama, or fix a failed connection test | [Setup and API profiles](quickstart.md) |
| Record a meeting, review a transcript or export notes | [Recording and review](features.md) |
| Choose Fast or Precise, interpret progress or retry a job | [Long recordings](long-audio.md) |
| Identify speakers offline or understand estimated turn boundaries | [Speaker separation](diarization.md) |
| Label my own turns or remove my enrollment | [Personal voiceprint](voiceprint-profiles.md) |

## Developing Finch

- [Run and deploy the product website](website.md)
- [Build and package the desktop app](quickstart.md#build-and-test)
- [Publish a version through GitHub Actions](releases.md)
- [Follow a recording through the desktop architecture](architecture.md)
- [Find the responsible Rust module or React component](modules.md)
- [Reproduce the performance measurements](performance.md)
- [Update the bundled speaker models](diarization.md#updating-the-models)
