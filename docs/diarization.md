# Local speaker separation

**Settings → Speakers → Separate speakers on this device** is enabled by default. For audio without a transcript, choose **Identify speakers** to run only the local models. This works offline without any API settings. Play individual turns, select a speaker to filter the list, or click a name to rename that speaker throughout the recording. The circular arrow refreshes the analysis before transcription and replaces manual labels.

Choose **Transcribe** to submit audio to your configured speech API. A local preview is reused when present. Otherwise Finch analyzes the entire file first. Finch merges nearby utterances by the same speaker and splits overlapping turns at a boundary. A mixed recording can still have cross-talk and incorrect labels. The transcript follows playback and keeps speaker names in text exports and AI note prompts.

Even a text-only model can return useful results because Finch knows which turn each request covers. This can produce many billable requests. Disable separation to send longer chunks and use the provider's own segmentation instead. Failed jobs preserve the last successful result. Cancellation prevents new API uploads, though an in-flight native inference pass may still finish locally.

## Updating the models

The [manifest](../frontend/src-tauri/models/manifest.json) lists model sources, SHA-256 digests, version, and operating thresholds. Both ONNX files ship with the app. The runtime uses [sherpa-onnx speaker diarization](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/models.html) with pyannote segmentation 3.0 INT8 and [3D-Speaker ERes2Net Base](https://github.com/modelscope/3D-Speaker).

1. Choose a compatible 16 kHz pyannote segmentation or sherpa-onnx speaker embedding model. Review its provenance and redistribution terms. Replace the corresponding ONNX file and update the notices under `frontend/src-tauri/models`.
2. Update the version, source, model name and SHA-256 of the actual ONNX file in the manifest. Use `shasum -a 256` on Mac or `Get-FileHash -Algorithm SHA256` on Windows. The embedding digest tags each stored voiceprint. A changed embedding model requires re-enrollment.
3. From `frontend`, run `node scripts/sidecar.mjs` and `cargo test --manifest-path src-tauri/Cargo.toml speakers::tests::model_smoke`. Update the pinned sherpa-onnx dependency and Cargo lockfile only when the runtime needs to change.
4. Check speaker count, timing, and false matches on representative meetings. A higher clustering threshold tends to merge more voices. A higher match threshold or larger runner-up margin makes personal matches more conservative. Rebuild the app after changes.

For the optional regression test, download [the four-speaker test file](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/0-four-speakers-zh.wav), set `FINCH_TEST_MEETING` to its absolute path and run `cargo test --manifest-path src-tauri/Cargo.toml speakers::tests::meeting -- --ignored --nocapture`. This fixture stays outside the app. The first utterance is compared with later speech, separately from the saved profile.
