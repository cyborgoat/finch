# Measuring transcription performance

For a 30-minute meeting, the targets are first text within a minute and completion within five minutes. Measure both from the start of transcription. A slow first request delays the ordered preview even if later requests have already finished.

## Local Fast run

A development test on macOS used an M5 Pro with 15 CPU cores and 24 GiB of memory, Ollama 0.40.22 with a warm `frozenlab/qwen3-asr:0.6b` model, and the bundled speaker models. The input was a public four-speaker Mandarin clip repeated to 30 minutes. The Rust test ran with one local request at a time. It made 63 requests and returned 282 segments across four speakers.

| Milestone | Elapsed from start |
| --- | ---: |
| First ordered text available to the UI | 0.447 s |
| Transcription requests complete | 14.982 s |
| Local speaker analysis complete | 41.937 s |
| Aligned transcript ready | 41.942 s |

The stages overlap, so their times do not add up. The test measures backend processing and excludes import, UI rendering and the final library commit. Repeated audio can behave differently from a real meeting. This run gives no accuracy score or timing estimate for Windows, OpenRouter, other models or a cold Ollama start.

## What happens before the first speaker update

A separate speaker-only comparison used the same 30-minute fixture. The native engine processes speech before it reports measurable progress. Most of the initial wait in this comparison came after loading the model.

| Configuration | Model load | First callback | Detection complete | Speakers / turns |
| --- | ---: | ---: | ---: | ---: |
| 2 threads, shift 0.1 | 0.052 s | 39.028 s | 196.267 s | 4 / 254 |
| 4 threads, shift 0.3 | 0.054 s | 11.026 s | 43.109 s | 4 / 255 |

Both thread count and window shift changed. The first row is a baseline for comparison. The current **Precise** mode uses the smaller shift with the same adaptive thread limit as **Fast**. Matching speaker counts alone cannot establish boundary or attribution accuracy.

## Reproduce the runs

Follow [desktop setup](quickstart.md) first. From `frontend`, run `node scripts/sidecar.mjs`. The following shell commands run from the repository root on macOS with curl and FFmpeg on the path. On Windows, use the same Cargo commands and set the environment variables in PowerShell with absolute paths.

```sh
work=$(mktemp -d)
curl -fL https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/0-four-speakers-zh.wav -o "$work/voices.wav"
ffmpeg -nostdin -stream_loop -1 -i "$work/voices.wav" -t 1800 -ac 1 -ar 16000 -c:a pcm_s16le "$work/meeting.wav"
export FINCH_TEST_MEETING="$work/meeting.wav"
FINCH_THREADS=2 FINCH_SHIFT=0.1 cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml speakers::tests::meeting -- --ignored --nocapture
FINCH_THREADS=4 FINCH_SHIFT=0.3 cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml speakers::tests::meeting -- --ignored --nocapture
```

For a shorter speaker regression test, set `FINCH_TEST_MEETING` to the original `voices.wav`. The test checks for four speakers and compares the first utterance against later turns without using your enrolled voiceprint.

To include speech recognition, start [your local Ollama service](local-ollama.md) with a speech model installed. Set the base URL and exact model ID for your installation. These example environment variables affect only the benchmark. The benchmark uses an isolated temporary library and sends the fixture to the loopback transcription endpoint. Leave `FINCH_PRECISE` and `FINCH_CONCURRENCY` unset for the Fast default.

```sh
export FINCH_BENCH_BASE_URL="http://127.0.0.1:11434/v1"
export FINCH_BENCH_MODEL="frozenlab/qwen3-asr:0.6b"
export FINCH_BENCH_WAV="$work/meeting.wav"
cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml ollama_benchmark -- --ignored --nocapture
FINCH_PRECISE=1 cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml ollama_benchmark -- --ignored --nocapture
```

The test prints elapsed milliseconds for milestones such as `first_text_ms`, `asr_ms`, `speakers_ms` in Fast mode and `total_ms`. It then checks that a replay with completed checkpoints and cached speaker turns produces the same text. This simulates an interruption before the result is saved. [Successful jobs clear speech checkpoints](long-audio.md#cancel-and-retry).

When comparing runs, record the hardware, model tag, server version, mode, audio duration and whether the server was warm. Compare fresh runs separately from replays. Use the same recording to check speaker changes and text near chunk boundaries.
