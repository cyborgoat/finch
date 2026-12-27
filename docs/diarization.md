# Local speaker separation

English · [简体中文](zh-CN/diarization.md)

Choose **Transcribe** or **Save & transcribe** to get text and speaker labels together. **Settings → Speakers → Separate speakers on this device** is enabled by default. Finch groups voices locally while your selected speech service handles transcription. To keep both steps offline, [configure a local speech model](local-ollama.md).

Finch labels unnamed voices **Speaker 1**, **Speaker 2** and so on in every interface language. Click a label beside a timestamp, enter a name and choose **Save** or press Enter. If **Speaker 1** and **Speaker 3** are both Alex, enter **Alex** for each. Finch groups their turns under Alex automatically. You can undo the last change for ten seconds.

A name applies to every turn with that label in the recording. You can edit it in the transcript or under **Speakers**. If a segment has no speaker label, naming it affects only that segment. Naming a speaker leaves the audio and saved voices unchanged. [Save a voiceprint](voiceprint-profiles.md) to recognize that person in other recordings.

On long recordings, Finch analyzes 15 minutes at a time. It uses overlapping audio at the boundaries and compares voice samples across windows. A short or ambiguous sample can receive a new speaker number. Review names before relying on attributions.

## How Finch assigns text

**Fast** runs the speech API and local detection together. Text appears in recording order. If the speaker pass finishes later, Finch updates the preview with speaker labels.

1. When available, Finch uses word timestamps that cover the text. It falls back to timed segments, then to the full text of each audio chunk. Incomplete timing data should never cost you words.
2. Finch compares each span with local speech. When several people spoke within one span, Finch estimates a split using their relative speaking time and nearby punctuation or word boundaries. When it cannot split the text, it chooses the speaker with the most overlap.
3. Speaker timing can be approximate. Listen again before attributing a quote, particularly when people interrupted each other.

**Precise** uses denser local analysis and transcribes each detected turn separately. Both modes use the same bundled models and support personal voice matching. Speaker names can appear in exports and AI note prompts. See [mode selection and provider-only labeling](long-audio.md#choose-a-processing-mode).

## Reusing local analysis

Finch reuses matching speaker turns and manual renames for the same recording. Changes to the audio, model manifest, processing mode, voiceprint, matching preferences or displayed speaker names can trigger a fresh analysis. A fresh analysis can assign different speaker numbers.

Speaker models load on demand. Initial speech detection can process the whole recording before the first measured progress update. See [performance measurements and regression tests](performance.md).

## Updating the models

The [manifest](../src-tauri/models/manifest.json) lists model sources, SHA-256 digests, version, and operating thresholds. Both ONNX files ship with the app. The runtime uses [sherpa-onnx speaker diarization](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/models.html) with pyannote segmentation 3.0 INT8 and [3D-Speaker ERes2Net Base](https://github.com/modelscope/3D-Speaker).

1. Choose a compatible 16 kHz pyannote segmentation or sherpa-onnx speaker embedding model. Review its provenance and redistribution terms. Replace the corresponding ONNX file and update the notices under `src-tauri/models`.
2. Update the version, source, model name and SHA-256 of the actual ONNX file in the manifest. Use `shasum -a 256` on Mac or `Get-FileHash -Algorithm SHA256` on Windows. The embedding digest tags each stored voiceprint. A changed embedding model requires re-enrollment.
3. From the repository root, run `node scripts/sidecar.mjs` and `cargo test --manifest-path src-tauri/Cargo.toml speakers::tests::model_smoke`. Update the pinned sherpa-onnx dependency and Cargo lockfile only when the runtime needs to change.
4. Check speaker count, timing, and false matches on representative meetings. A higher clustering threshold tends to merge more voices. A higher match threshold or larger runner-up margin makes personal matches more conservative. Rebuild the app after changes.
