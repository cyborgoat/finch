# Finch desktop development

This directory contains the React client and Tauri 2 Rust core for macOS and Windows. Install the [native prerequisites](../docs/quickstart.md), then run these commands here.

```sh
npm ci
npm run desktop
```

The desktop command starts Vite and the native shell together. It also stages FFmpeg. Use **Settings → Models → Transcription** and **Settings → Models → AI model** to configure optional endpoints. No credentials are required to build Finch.

## Checks and packaging

| Command | Purpose |
| --- | --- |
| `npm run lint` | Lint the desktop UI |
| `npm run build` | Type-check and bundle the React client |
| `node scripts/sidecar.mjs` | Prepare FFmpeg before standalone Cargo tests |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Run native tests with local fixtures and a loopback HTTP server |
| `npm run package -- --bundles app` | Build a macOS application on a Mac |
| `npm run package -- --bundles nsis` | Build the Windows installer on Windows |

Before publishing, read the [FFmpeg build instructions](../docs/quickstart.md#build-and-test) and [version and release checklist](../docs/releases.md). For development, see the [module map](../docs/modules.md), [benchmark instructions](../docs/performance.md) and [model update checklist](../docs/diarization.md#updating-the-models).
