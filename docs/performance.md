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

Follow [desktop setup](quickstart.md) first. Run `node scripts/sidecar.mjs` from the repository root. The following shell commands run from the repository root on macOS with curl and FFmpeg on the path. On Windows, use the same Cargo commands and set the environment variables in PowerShell with absolute paths.

```sh
work=$(mktemp -d)
curl -fL https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/0-four-speakers-zh.wav -o "$work/voices.wav"
ffmpeg -nostdin -stream_loop -1 -i "$work/voices.wav" -t 1800 -ac 1 -ar 16000 -c:a pcm_s16le "$work/meeting.wav"
export FINCH_TEST_MEETING="$work/meeting.wav"
FINCH_THREADS=2 FINCH_SHIFT=0.1 cargo test --locked --manifest-path src-tauri/Cargo.toml speakers::tests::meeting -- --ignored --nocapture
FINCH_THREADS=4 FINCH_SHIFT=0.3 cargo test --locked --manifest-path src-tauri/Cargo.toml speakers::tests::meeting -- --ignored --nocapture
```

For a shorter speaker regression test, set `FINCH_TEST_MEETING` to the original `voices.wav`. The test checks for four speakers and compares the first utterance against later turns without using your enrolled voiceprint.

To include speech recognition, start [your local Ollama service](local-ollama.md) with a speech model installed. Set the base URL and exact model ID for your installation. These example environment variables affect only the benchmark. The benchmark uses an isolated temporary library and sends the fixture to the loopback transcription endpoint. Leave `FINCH_PRECISE` and `FINCH_CONCURRENCY` unset for the Fast default.

```sh
export FINCH_BENCH_BASE_URL="http://127.0.0.1:11434/v1"
export FINCH_BENCH_MODEL="frozenlab/qwen3-asr:0.6b"
export FINCH_BENCH_WAV="$work/meeting.wav"
cargo test --locked --manifest-path src-tauri/Cargo.toml ollama_benchmark -- --ignored --nocapture
FINCH_PRECISE=1 cargo test --locked --manifest-path src-tauri/Cargo.toml ollama_benchmark -- --ignored --nocapture
```

The test prints elapsed milliseconds for milestones such as `first_text_ms`, `asr_ms`, `speakers_ms` in Fast mode and `total_ms`. It then checks that a replay with completed checkpoints and cached speaker turns produces the same text. This simulates an interruption before the result is saved. [Successful jobs clear speech checkpoints](long-audio.md#cancel-and-retry).

When comparing runs, record the hardware, model tag, server version, mode, audio duration and whether the server was warm. Compare fresh runs separately from replays. Use the same recording to check speaker changes and text near chunk boundaries.

## Chat overview request comparison

The `casual_six_page_overview` Rust fixture asks “what did we talked about” over six transcript passages of 1,200 repeated words each. All runs used the same machine and a loopback OpenAI-compatible mock. The original mock planner requested a complete review. The first revision sent all six passages in one request. The recording memory route sends a short excerpt from each passage. Counts include planning, extraction and synthesis. Token estimates use o200k over serialized requests and responses including framing.

| Route | Requests | Input | Output | First answer / total, cold | First answer / total, warm |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 8 | 9,420 | 180 | 246.64 / 246.66 ms | 20.66 / 20.67 ms |
| Local overview | 1 | 7,927 | 24 | 238.93 / 238.96 ms | 12.09 / 12.10 ms |
| Recording memory | 1 | 1,112 | 24 | 228.21 / 228.23 ms | 1.95 / 1.95 ms |
| Recording memory with tools | 1 | 1,362 | 24 | 230.33 / 230.35 ms | 3.63 / 3.65 ms |
| Memory with task-specific tools and shorter instructions | 1 | 822 | 24 | 236.26 / 236.34 ms | 3.26 / 3.27 ms |

Timing starts at local source preparation and ends when the answer completes. The first run includes tokenizer initialization. The second reuses the tokenizer. The first two routes rebuild the source library each time. The memory routes read a saved digest. The latest route retained excerpts from all six passages and reduced input by about 40% compared with the earlier tool-enabled request. In the latest run, inserting the recording, building the digest and computing its revision took 3.50 ms once, before either question. Each timing is one observation. The mock returns fixed JSON replies, so these figures exclude model inference, remote latency and UI rendering. They do not measure production speed or answer quality.

On the same six-passage recording, “Hi” used one OpenAI-compatible mock request both before and after the change. Estimated input fell from 2,070 to 44 tokens with the same 21-token mock response. The greeting bypasses digest lookup, history, source tools and model discovery. The separate conversation fixture checks that a capability question can finish in one model request with no source lookup or review confirmation on both supported protocols.

In the loopback “Compare pricing?” fixture the native OpenAI and Anthropic paths each use two requests, down from three with the separate planner. The first requests a search and the next answers from the matching passage. No unrelated transcript or notes appear in either request. A mock gateway that explicitly rejects native tools uses three requests including the rejection and structured fallback.

### Spelling tool selection

The 30-minute bilingual fixture in `spelling_button_skips_selection_and_typed_check_uses_model` has 600 segments and 30 unambiguous dictionary corrections. Both paths returned all 30 suggestions. One local run with a fresh index per path and an OpenAI-compatible loopback mock gave these results.

| Entry point | Requests | Estimated input / output tokens | First suggestion / completion |
| --- | ---: | ---: | ---: |
| Typed “Check spelling” | 1 | 248 / 38 | 13.51 / 13.85 ms |
| Check spelling button | 0 | 0 / 0 | 11.27 / 11.58 ms |

Timing starts with the prepared library and excludes real model latency and UI rendering. Ambiguous corrections require additional model review on both paths.

A repeat run of the same fixture after the progress and retry changes used one request for typed spelling (248 / 38 estimated tokens, 13.46 / 13.80 ms) and zero requests for the button (11.38 / 11.71 ms). These timings measure local overhead with a mock provider.

In the required lookup test, the mock first replies with prose to a required count, speaker or quote lookup. Recovery takes three model requests in total (initial selection, structured retry and answer) and one local lookup. If both selections fail, Finch stops after two requests without reading the recording.

### Spelling recovery

With the same local 30-minute fixture, the button still used zero model calls (11.50 / 11.82 ms to first suggestion / completion). Typed spelling still used one call (248 / 38 estimated tokens, 13.50 / 13.87 ms). These small differences are within run-to-run variation.

The two-page partial-response fixture keeps two valid decisions from a three-match page. Previously a missing decision discarded the entire page without a retry. Recovery adds one request for the unresolved match, excludes the completed passage and still checks the second page. A mock HTTP 401 stops new requests immediately.

The 29-match fixture in `one_quiet_stream_does_not_abandon_29_matches` uses one repeated term. Splitting the same excerpts into groups of 16 and 13 increases the estimated prompt size from 868 tokens in one request to 966 across two before retries. With one simulated idle timeout, the second batch finished first and a third request recovered the first batch. All 29 decisions arrived exactly once.

The real-time loopback test `slow_streaming_spelling_batch_keeps_making_progress` sends reasoning and answer fragments 21 seconds apart. The response completed in 63 seconds, beyond the old 60-second limit for the entire batch. The test is opt-in because of its duration. These results measure mock behavior and do not establish a live provider failure rate.
