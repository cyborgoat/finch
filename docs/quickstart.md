# Finch desktop setup

Run the commands in [the README](../README.md) from a native Mac or Windows development environment. The desktop shell starts Vite during development and embeds its static build in packaged apps. The browser preview alone cannot access the library.

## Manage API profiles

Open **Settings → Transcription** or **Settings → AI model** and select **Add profile** in the upper right. Give the profile a unique name within that category, then enter its base URL, model ID, and API key. **Save & use** makes it active. Existing single connections appear as profiles automatically.

The list marks the current profile as **Active**. Choose **Use profile** on another row to switch immediately. You can also switch when reviewing new audio, before transcribing a saved recording, or when creating an AI note. Switches apply to future requests. Transcription and AI notes remember their selections independently.

Select the pencil beside any profile and choose **Save changes** to update it. Editing keeps the current selection. **Delete** removes the profile and its stored key. If you delete the active profile, Finch selects the most recently used remaining profile. Two profiles can share a base URL and keep different keys.

## Connect a speech API

In **Settings → Transcription**, use the base URL up to the API version, such as `https://api.openai.com/v1`. Finch appends `/audio/transcriptions`. Enter a model available to your account. Leave response format at **Model default** unless your provider supports a specific alternative.

By default, Finch determines speaker turns on device and sends separate requests to the API. This also works for models with text-only responses. To use the provider’s timing or speaker labels instead, disable local separation in **Settings → Speakers**. For models that support it, choose `verbose_json` for timed segments or `diarized_json` for speaker turns. A text-only response still supports reading, export, and AI notes. Each 12-minute request has independent speaker identities.

## Connect an AI model

In **Settings → AI model**, Finch defaults to OpenAI Chat Completions and appends `/chat/completions` to the base URL. For the native Anthropic API, select **Advanced → API format → Anthropic Messages** and enter `https://api.anthropic.com`. Finch appends `/v1/messages`.

Use HTTPS for remote services. A custom model server running on this computer can use an HTTP loopback URL such as `http://127.0.0.1:8000/v1` and an empty key. Local connections bypass system proxies.

**Test connection** sends a bundled half-second audio fixture or a short text prompt. Your provider may charge for it. Save separately to apply the configuration. Stored keys stay in Keychain on macOS or Credential Manager on Windows. Changing endpoints requires entering the key for the new destination.

## Build and test

From `frontend`, run `npm run lint` and `npm run build`. Run `node scripts/sidecar.mjs` before `cargo test --locked --manifest-path src-tauri/Cargo.toml`. The provider test binds to a temporary loopback port and needs no real credentials.

The two ONNX files are included in the repository. The build verifies their checksums before packaging. The first Cargo build downloads the matching static sherpa-onnx runtime. For an offline native build, provide its release archive through SHERPA_ONNX_ARCHIVE_DIR.

The desktop scripts stage a native FFmpeg executable. To build the pinned, audio-only FFmpeg 9.1 used here, run `bash scripts/build-ffmpeg.sh` from `frontend` on macOS or Windows MSYS2 UCRT64 with GCC, make, tar, xz, and curl. Subsequent desktop builds automatically prefer that binary. Set `FINCH_FFMPEG_PATH` to use a specific self-contained binary for your platform. Without either override, the npm installer supplies a development binary. The Apple Silicon build reports `--enable-nonfree`. Before publishing, use a redistributable FFmpeg build, include its required notices and source materials, and sign the resulting packages. The repository does not configure distribution certificates or notarization.

The GitHub Actions desktop workflow builds the Mac application and Windows NSIS installer on native runners. Local outputs appear under `frontend/src-tauri/target/release/bundle`.
