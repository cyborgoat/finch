# Long recordings and retries

English · [简体中文](zh-CN/long-audio.md)

Finch handles up to six hours of audio. Imported files also have an 8 GiB limit. Finch saves a local 16 kHz mono WAV before transcription. Confirm the active speech profile before sending audio.

A five-hour normalized recording takes about 576 MB. Allow additional space for the original capture tracks and processing. Finch writes each selected source in consecutive half-hour WAV files, checks available space during capture and joins the parts when you stop. If processing fails, the error gives the location of the retained files. Keep them until you have recovered your audio.

## Choose a processing mode

Open **Settings → Speech models**, select **Edit** beside a profile and choose **Processing mode**. New profiles use **Fast**. The speaker switch in **Settings → Speakers** applies across profiles.

| Mode | Local speakers on | Local speakers off |
| --- | --- | --- |
| **Fast** | Transcribe in roughly 30-second chunks while identifying speakers locally. Add labels to the preview when ready. | Use the same short chunks and number the voices detected by the provider. |
| **Precise** | Wait for denser speaker analysis, then send one request per detected turn, splitting turns longer than 12 minutes. | Send consecutive chunks of up to 12 minutes and number the voices detected by the provider. |

Finch can raise the level of quiet speech by up to 12 dB in temporary uploads when speech stands out from background noise and there is enough headroom. Your saved audio, speaker analysis and timeline stay unchanged.

Choose **Fast** for an early preview. Finch looks for sustained pauses in the last two seconds of each chunk. If a cut falls within speech, later requests may include up to half a second of preceding audio once the provider has returned reliable word times. Finch removes a duplicate only when the same word covers the same speech in both clips. Words heard in just one clip keep their original times. Uncertain repetitions remain available for review. If timing is missing on an overlapping response, Finch retries that chunk without overlap.

**Precise** can help when a text-only model combines different speakers in one sentence. A conversation with frequent interruptions can produce hundreds of requests. Check the provider's duration limits, pricing and rate limits before choosing this mode.

## Read progress

- The recording list summarizes both stages when local speakers are enabled. Transcription contributes two thirds and speaker analysis one third. Percentages describe completed work. Remaining time varies with the model, server and recording.
- Select the recording for separate progress bars, elapsed time and the completed part or turn count. A moving bar means the current stage has no measurable percentage yet. The first local segmentation pass can take a while on long recordings.
- Text appears in audio order. Later parts can finish while an earlier request is still pending. Labels may arrive after the text. Speaker timing can be approximate. [Review how Finch assigns speakers](diarization.md#how-finch-assigns-text).
- Wait for completion before exporting or generating notes from the new transcript. The preview is provisional. Finch replaces the saved transcript only on success.

## Cancel and retry

Finch permits one active job per recording. Transcription shares four remote request slots and one loopback slot with Chat and note generation across recordings. For transcription, Finch retries connection failures and HTTP 429, 500, 502, 503 and 504 responses up to twice. Rate limiting reduces concurrency for that job. A numeric `Retry-After` longer than 60 seconds ends the attempt.

**Cancel** asks for confirmation. **Cancel and discard** stops new uploads and discards partial transcription results. Starting again sends the audio from the beginning. Previously saved transcripts and notes stay intact. The provider may still bill received requests, and a native speaker pass already in progress may finish locally. After an interruption or failure, start transcription again with the same profile to reuse matching completed parts. Finch checks the audio, profile ID, model, endpoint, format, mode, transcript language, vocabulary hints, local labeling and part boundaries. Changing these can require new requests.

A successful transcription clears partial results. Transcribing again after success sends audio again, even if Finch can reuse local speaker analysis. Replacing the audio or deleting the recording clears both caches.

See [connection troubleshooting](quickstart.md#troubleshoot-a-connection) and [measured performance](performance.md).

## Generate notes from a long meeting

Choose **Generate note** after transcription finishes. Short transcripts can fit one request. For longer meetings, Finch reviews batches in parallel, puts the findings in transcript order and consolidates them before writing the note. Finch filters out repetition, greetings and incidental dialogue. For meeting summaries, [Summary style](features.md) controls how much context Finch keeps at each step. Detailed can use more tokens during review. Each style plans one final writing request, even for long meetings. If the findings exceed the available space, Finch condenses them first. Small model limits can reduce detail. Use Chat to look up specific details. The requested template and response language apply throughout. Each model request may be billed.

Remote models can process up to four batches at once during review and consolidation. Loopback models process one at a time. The progress count includes all completed batches, even if an earlier batch is still running.

- **Cancel** asks before discarding the current generation’s saved steps. Starting it again runs a fresh review.
- **Resume generation** reuses completed steps after an interruption or failure. Generating the same template also checks for matching work. Keep the transcript, model profile and template unchanged to reuse it.
- **Retry final summary** or **Retry final note** resumes writing from saved findings. A recovery draft remains available in Notes if the final writing stage failed after a multi-batch review.
- Finch checks the space available for each request. When the gateway rejects the input size, reasoning uses up the reply, or an answer is cut off, Finch splits or shortens the affected material and continues. Each original batch and the final writing step allow up to four additional requests for recovery. A plain empty answer can trigger one streaming retry per job.
- **Reduced coverage** means Finch selected transcript excerpts locally for some passages. These may remain in the original language. Review the transcript for exact wording and attribution.
- If size limits persist during final writing, Finch saves a **Condensed summary** from available findings. **Refine summary** uses the saved findings to write a new note. You can switch models first. After changing the transcript, template or writing preferences, generate a fresh note instead.
- If the gateway rate-limits a request (HTTP 429), Finch pauses new requests for that note and waits for the gateway’s `Retry-After` interval, or two seconds if none is given. A wait longer than 60 seconds ends the attempt and keeps completed steps for resuming. For waits up to 60 seconds, Finch reduces concurrency and retries the affected batch once if its request budget allows.
- Repeated rate limits on the same batch, refusals, outages and invalid credentials stop generation. Check the model and step shown in the error before resuming.
- The app saves completed work locally. An unavailable speech or language service must be restored before the affected step can finish. Review decisions, dates and assignments against the transcript.
