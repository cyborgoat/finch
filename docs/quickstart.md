# Finch desktop setup

Install Node.js 22.12 or newer, stable Rust and the [Tauri native prerequisites](https://v2.tauri.app/start/prerequisites/). Use macOS 14.2+ with Xcode or Windows 10/11 x64 with Visual Studio C++ Build Tools, the Windows SDK and WebView2. From the repository root, run the following commands.

```sh
cd frontend
npm ci
npm run desktop
```

The desktop shell starts Vite during development. Running Vite alone cannot access the library. You can record, import, identify speakers and write notes before adding any API profiles.

For a fully local setup, follow [Run Finch offline with Ollama](local-ollama.md) to start the service and configure both speech and AI notes.

## Manage API profiles

Open **Settings → Models → Transcription** or **Settings → Models → AI model** and select **Add profile** in the upper right. Give the profile a unique name within that category, then enter its base URL, model ID, and API key. **Save & use** makes it active. Existing single connections appear as profiles automatically.

The list marks the current profile as **Active**. Choose **Use profile** on another row to switch immediately. You can also switch when reviewing new audio, before transcribing a saved recording, or when creating an AI note. Switches apply to future requests. Transcription and AI notes remember their selections independently.

Select the pencil beside any profile and choose **Save changes** to update it. Editing keeps the current selection. **Delete** removes the profile and its stored key. If you delete the active profile, Finch selects the most recently used remaining profile. Two profiles can share a base URL and keep different keys.

## Connect a speech API

Finch appends `/audio/transcriptions` to the base URL. Set **Response format** to **Model default** to let the server choose its default JSON response. Enter the exact model ID separately from the profile's display name.

| Example | Base URL | Model ID | Key |
| --- | --- | --- | --- |
| OpenRouter Qwen3 ASR | `https://openrouter.ai/api/v1` | `qwen/qwen3-asr-1.7b` | OpenRouter API key |
| Ollama on this computer | `http://127.0.0.1:11434/v1` | `frozenlab/qwen3-asr:0.6b` | Leave empty for local Ollama |
| OpenAI | `https://api.openai.com/v1` | A transcription model enabled on your account | OpenAI API key |

Finch submits a multipart WAV file and model ID. The server must support this request format. A JSON-only endpoint expecting base64 audio or an interactive chat prompt is insufficient. The Ollama example was exercised locally with Ollama 0.40.22. Check `ollama list` for the installed model tag and make sure the local server is running. The OpenRouter example requires a live connection test with your account.

**Processing mode** defaults to **Fast**. Use **Precise** to send each locally detected speaker turn separately. See [how modes affect requests and timing](long-audio.md).

If supported by your provider, select `verbose_json` for timestamps, `diarized_json` for speaker turns or `text` for a plain-text response. To rely on provider speaker labels, disable **Settings → Speakers → Separate speakers on this device**. Provider identities are scoped to each request.

## Connect an AI model

In **Settings → Models → AI model**, Finch defaults to OpenAI Chat Completions and appends `/chat/completions` to the base URL. For the native Anthropic API, select **Advanced → API format → Anthropic Messages** and enter `https://api.anthropic.com`. Finch appends `/v1/messages`.

## Test and save

Use HTTPS for remote services. A custom model server running on this computer can use an HTTP loopback URL such as `http://127.0.0.1:8000/v1` and an empty key. Local connections bypass system proxies.

**Test connection** sends a bundled half-second audio fixture or a short text prompt. Your provider may charge for it. Save separately to apply the configuration. Stored keys stay in Keychain on macOS or Credential Manager on Windows. Changing endpoints requires entering the key for the new destination.

## Troubleshoot a connection

| Symptom | What to check |
| --- | --- |
| 404 | Remove the final operation path from the base URL. Check the API version, exact model ID and tag. OpenRouter uses `qwen/qwen3-asr-1.7b`. |
| 400 or 422 | Try **Model default** and check that the server accepts multipart WAV at the transcription endpoint. |
| 401 or 403 | Check the key for the selected profile and its access to that model. |
| 429 | Check quota, billing and rate limits. Wait before retrying. [Completed parts may be reused](long-audio.md#cancel-and-retry). |
| Local connection fails | Check that the server is listening on the configured port and exposes the transcription route. A working chat model alone does not confirm audio support. |

## Build and test

From `frontend`, run `npm run lint` and `npm run build`. Run `node scripts/sidecar.mjs` before `cargo test --locked --manifest-path src-tauri/Cargo.toml`. The provider test binds to a temporary loopback port and needs no real credentials.

The two ONNX files are included in the repository. The build verifies their checksums before packaging. The first Cargo build downloads the matching static sherpa-onnx runtime. For an offline native build, provide its release archive through `SHERPA_ONNX_ARCHIVE_DIR`.

The desktop scripts stage a native FFmpeg executable. To build the pinned, audio-only FFmpeg 9.1 used here, run `bash scripts/build-ffmpeg.sh` from `frontend` on macOS or Windows MSYS2 UCRT64 with GCC, make, tar, xz, and curl. Subsequent desktop builds automatically prefer that binary. Set `FINCH_FFMPEG_PATH` to use a specific self-contained binary for your platform. Without either override, the npm installer supplies a development binary. The Apple Silicon build reports `--enable-nonfree`. Before publishing, use a redistributable FFmpeg build, include its required notices and source materials, and sign the resulting packages. The repository does not configure distribution certificates or notarization.

From `frontend`, run `npm run package -- --bundles app` on macOS or `npm run package -- --bundles nsis` on Windows.

The [GitHub Actions desktop workflow](../.github/workflows/desktop.yml) builds the Mac application and Windows NSIS installer on native runners. Local outputs appear under `frontend/src-tauri/target/release/bundle`.
