# Finch desktop setup

English · [简体中文](zh-CN/quickstart.md)

## Install a release

- **[Download for Mac](https://github.com/x21labs/finch/releases/latest/download/Finch.dmg)** — Open the DMG and drag Finch to Applications. The same download works on Apple Silicon and Intel Macs running macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/latest)** — Download `Finch-<version>-x64-setup.exe` and run the installer on Windows 10 or 11 (x64).

The Windows installer is unsigned. On macOS, Finch is ad hoc signed and hasn’t been notarized. If macOS says it can’t verify Finch, continue only if you trust the download.

1. Open **Finch** from **Applications** once and dismiss the verification warning.
2. Go to **System Settings → Privacy & Security**. Scroll down to **Security** and click **Open Anyway** next to Finch.
3. Click **Open** to confirm. If **Open Anyway** is missing, try opening Finch from Applications again, then return to Privacy & Security.

If macOS says the app is damaged or will harm your Mac, stop and review [Apple’s guidance on security alerts](https://support.apple.com/en-us/102445).

For updates, choose **Settings → About → Check for updates**. **View downloads** opens the [official download page](https://finch.x21labs.com/#download). Save your work and quit Finch before replacing the Mac app or running the Windows installer.

Choose **Record** and then **Start recording**. Select **Minimize** to keep a [floating timer](features.md#record-or-import) above other apps. Choose **Stop and review**, then **Save locally**. You can also import audio. Set up API profiles below for transcription, AI notes or Chat.

## Run from source

Install Node.js 22.12 or newer, stable Rust and the [Tauri native prerequisites](https://v2.tauri.app/start/prerequisites/). Use macOS 14.2+ with Xcode or Windows 10/11 x64 with Visual Studio C++ Build Tools, the Windows SDK and WebView2. From the repository root, run the following commands.

```sh
npm ci
npm run tauri dev
```

After setup, run `npm run tauri dev` from the root. The desktop shell starts Vite on port 2001. Running `npm run dev` alone starts Vite without access to the native library. You can record, import and write notes before adding any API profiles. Set up a speech model to transcribe audio and identify speakers.

For a fully local setup, follow [Run Finch offline with Ollama](local-ollama.md) to start the service and configure speech and language models.

## Choose a data folder

Finch starts with your existing library in the system’s application data folder. **Settings → Storage** shows its full path.

1. Finish any recording, transcription or chat request. Save or discard pending edits. Unsent chat drafts are held in memory and will disappear on restart.
2. Select **Choose folder…**. Choose an empty, writable folder for a new library or an existing Finch folder containing `library.sqlite` and `audio/`. Use a private folder you trust.
3. Review **Original folder** and **Destination** before confirming. For an empty destination, select **Start fresh** or **Migrate library**. Finch restarts after switching.

- **Start fresh** creates a blank library. All existing files remain at the original path shown in the dialog.
- **Migrate library** copies saved recordings, transcripts, notes, chats, settings, templates and model profiles. Finch checks the copy before switching. The original stays in place as an independent backup. Re-enter API keys in the copied profiles. Voiceprints stay with the original library. Enroll again in the copy.
- **Switch and restart** opens an existing Finch library without merging or replacing its contents.

Choose **Use default folder** or select the previous folder under **Recent libraries** to go back. Changes in one library do not sync to the other.

Storage shows the recording count, total duration and size of the database, audio and staging files. **Open folder** reveals the active library in Finder or File Explorer. Finch remembers up to five other custom library paths on this computer. Select **Switch** beside a recent library to reopen it.

Keep external drives connected while Finch is open. If the folder is unavailable at startup, reconnect it and select **Retry**, choose a different folder, or return to the default. Close any other Finch instance using the same library before opening it.

## Manage API profiles

The speech model handles automatic speech recognition (ASR), turning audio into text. The large language model (LLM) generates notes and answers questions in Chat.

Open **Settings → Speech models** or **Settings → Language models** and select **Setup guide**. Choose Ollama, a hosted API or a compatible server. You can mix services, for example local transcription and a hosted model for notes and Chat. The guide shows the fields for the selected task. **Fill new profile** copies an example into a blank form without saving it or sending a request. The guide stays available while you edit a profile, with autofill disabled to protect your changes.

To enter settings manually, select **Add profile**. Give the profile a unique name within that category, then enter its base URL, model ID, and API key. **Save & use** makes it active. Existing single connections appear as profiles automatically.

The list marks the current profile as **Active**. Click another profile card to switch immediately, or focus it and press Enter or Space. **Edit** and **Duplicate** leave the active profile unchanged. You can also switch when reviewing new audio, before transcribing a saved recording, when creating an AI note or in Chat. Changing the language model profile affects future requests for both notes and chat. The speech profile is independent.

Select **Edit** beside any profile and choose **Save changes** to update it. Editing keeps the current selection. **Delete** removes the profile and its stored key. If you delete the active profile, Finch selects the most recently used remaining profile. Two profiles can share a base URL and keep different keys. **Duplicate** creates an editable copy without the key or certificate exception. You can reveal a newly entered key while editing. Stored keys stay in the system credential store.

## Connect a speech API

Finch appends `/audio/transcriptions` to the base URL. Under **Advanced settings**, set **Response format** to **Model default** to let the server choose its default JSON response. Enter the exact model ID separately from the profile's display name.

| Example | Base URL | Model ID | Key |
| --- | --- | --- | --- |
| OpenRouter Qwen3 ASR | `https://openrouter.ai/api/v1` | `qwen/qwen3-asr-1.7b` | OpenRouter API key |
| Ollama on this computer | `http://127.0.0.1:11434/v1` | `frozenlab/qwen3-asr:0.6b` | Leave empty for local Ollama |
| OpenAI | `https://api.openai.com/v1` | A transcription model enabled on your account | OpenAI API key |

Finch submits a multipart WAV file and model ID. The server must support this request format. A JSON-only endpoint expecting base64 audio or an interactive chat prompt is insufficient. The Ollama example was exercised locally with Ollama 0.40.22. Check `ollama list` for the installed model tag and make sure the local server is running. The OpenRouter example requires a live connection test with your account.

**Processing mode** defaults to **Fast**. Use **Precise** to send each locally detected speaker turn separately. See [how modes affect requests and timing](long-audio.md).

If supported by your provider, select `verbose_json` for timestamps, `diarized_json` for speaker turns or `text` for a plain-text response. To rely on provider speaker labels, disable **Settings → Speakers → Separate speakers on this device**. Provider identities are scoped to each request.

## Connect a language model

In **Settings → Language models**, Finch defaults to OpenAI Chat Completions and appends `/chat/completions` to the base URL. For the native Anthropic API, select **API format → Anthropic Messages** and enter `https://api.anthropic.com`. Finch appends `/v1/messages`.

New language profiles use **Auto** for **Context window (tokens)**, **Max output tokens** and **Thinking effort**. To change these, select **Edit** and expand **Advanced settings** below the API key and privacy notice. Select **Reset to Auto** and **Save changes** to restore all three defaults. Finch checks for missing limits on first use. **Test connection** checks immediately and shows available limits. Save changes to keep those values.

Auto uses the full detected context window, including sizes above 262,144 tokens. When the limit is unknown, Chat estimates 262,144 tokens and AI notes start with a 32,768-token window (shrinking automatically if the server reports a smaller context limit). This does not change your server configuration. For local models, check [Ollama context settings](local-ollama.md#optional-longer-context-for-notes-and-chat).

For Chat, Auto uses the reported maximum output that fits after input. If the server does not publish a maximum, OpenAI-compatible servers choose the final reply limit, while Anthropic Messages, tool selection, batch reviews and AI notes default to 8,192 tokens. Higher explicit or reported ceilings are honored when room allows, and compact note retries can use spare context up to 16,384 tokens. Set a smaller ceiling to control cost or enter a custom limit if your provider's default cuts replies short.

**Thinking effort** leaves final replies up to the model by default while automatically requesting lower effort for internal steps (source selection, batch reviews, and note extraction/merging) when supported. If a model rejects the automatic effort setting, Finch retries without it. OpenAI endpoints must accept `max_completion_tokens` for requests with an output limit. Anthropic uses `max_tokens`. Select **Low**, **Medium** or **High** only when supported by your model and gateway. Thinking shares the reply budget.

To [ask a question about a recording](features.md#ask-about-a-recording), open **Chat** and select the model name beside the send button to check the destination, switch profiles or open **Manage profiles**. The **What Finch sends** notice under **Settings → Language models** explains what each service receives. Transcription, note generation and chat start when you select the action, without a separate confirmation. Chat sends the question, source metadata and relevant history. It can then request excerpts from the selected sources. Type `@` to prioritize a saved note. Comprehensive reviews can send all permitted sources in batches and incur multiple API charges. Switching models can send those earlier turns to the new provider.

## Test and save

Prefer HTTPS. If your internal server only supports HTTP, enter the scheme explicitly, for example `http://inference.internal:8000/v1`. Finch shows an inline warning beside **Base URL** when you add a remote HTTP profile or change its address. Saving acknowledges the warning for that profile and address. Reopening the profile, switching models or restarting Finch leaves the warning hidden. Anyone able to observe that traffic can read the API key and any audio, transcripts, notes or chat messages you send. Use HTTP only on a trusted network. Finch connects directly for HTTP and loopback addresses and never follows redirects. A model server on your own computer can use `http://127.0.0.1:8000/v1` and an empty key.

**Test connection** sends a bundled half-second audio sample or a short text prompt. Your provider may charge for it. For a successful or failed test, Finch shows the status and elapsed time beside the button, along with any context and output limits the language model reports. If a certificate needs your decision, Finch shows one inline notice in the editor. Save separately to apply the configuration.

**Connected** means the service responded successfully. Testing a new or changed HTTP address leaves any encryption warning visible until you save the profile.

Finch stores keys in Keychain on macOS or Credential Manager on Windows. After you save a key or grant access, Finch reuses it in memory for that profile and endpoint until you quit, change the key or remove the profile. Changing endpoints requires entering the key for the new destination.

If macOS asks for permission to access a saved Finch API key, choose **Always Allow** to remember your approval across launches. **Allow Once** can prompt again after restarting Finch. See [Apple’s Keychain access guide](https://support.apple.com/guide/mac-help/kychn002/mac).

## Troubleshoot a connection

If **Test connection** fails, use **Copy details** in the profile editor. The report includes the app version, operating system, API format, server origin and available error details. Review the hostname before sharing. The report omits the API key, URL path and request content.

| Symptom | What to check |
| --- | --- |
| DNS lookup failed | Confirm the internal hostname resolves on this computer and connect to your organization’s network if required. |
| Connection refused or timeout | Check the port, server availability and network access from this computer. |
| Certificate warning | Finch checks both public and system roots. Select **Continue anyway** to retry without verifying the server’s identity. An impersonator could read your API key and data. Saving the profile keeps this exception for its current base URL. Select **Enable verification** or edit the URL to restore checks. |
| TLS error | Confirm that this port serves HTTPS and that the server presents a valid certificate chain for this hostname. |
| 404 | Remove the final operation path from the base URL. Check the API version, exact model ID and tag. OpenRouter uses `qwen/qwen3-asr-1.7b`. |
| 400 or 422 | Try **Model default** and check that the server accepts multipart WAV at the transcription endpoint. |
| 401 or 403 | Check the key for the selected profile and its access to that model. |
| 429 | Check quota, billing and rate limits. Wait before retrying. [Completed parts may be reused](long-audio.md#cancel-and-retry). |
| Chat returns no answer text | Check **Source activity** and the model’s output limit. A reasoning model may use its entire allowance before writing an answer. Finch retries an empty answer or review batch once per question. A manual retry can incur another charge. |
| Local connection fails | Check that the server is listening on the configured port and exposes the transcription route. A working chat model alone does not confirm audio support. |

## Build and test

From the repository root, run `npm run lint`, `npm test` and `npm run build`. Run `node scripts/sidecar.mjs` before `cargo test --locked --manifest-path src-tauri/Cargo.toml`. The provider test binds to a temporary loopback port and needs no real credentials.

The two ONNX files are included in the repository. The build verifies their checksums before packaging. The first Cargo build downloads the matching static sherpa-onnx runtime. For an offline native build, provide its release archive through `SHERPA_ONNX_ARCHIVE_DIR`.

Finch calls a local FFmpeg executable to import audio, mix microphone and system sound, trim recordings, remove silence and convert audio to 16 kHz mono WAV. Release builds use the pinned audio-only FFmpeg 9.1. To reproduce it, run `bash scripts/build-ffmpeg.sh` from the repository root on macOS with Xcode or Windows MSYS2 UCRT64 with GCC, make, diffutils, tar, xz and curl. You can pass the downloaded source archive as the first argument. The script checks its SHA-256 and the bundled license.

The desktop build prefers `FINCH_FFMPEG_PATH`, then the locally built binary, then a development binary from npm. Keep that npm fallback out of releases. The Apple Silicon fallback reports `--enable-nonfree`.

From the repository root, run `npm run tauri build -- --bundles app` on macOS or `npm run tauri build -- --bundles nsis` on Windows.

Local outputs appear under `src-tauri/target/release/bundle`. Follow the [release guide](releases.md) to publish all platforms with a version change on `main`.
