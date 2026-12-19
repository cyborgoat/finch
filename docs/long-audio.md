# Long recordings and retries

Finch handles up to two hours of audio. Imported files also have a 500 MB limit. Finch saves a local 16 kHz mono WAV before transcription. Confirm the active speech profile before sending audio.

## Choose a processing mode

Open **Settings → Models → Speech model (ASR)**, edit a profile with the pencil and choose **Processing mode**. New profiles and older profiles without a mode use **Fast**. The speaker switch in **Settings → Speakers** applies across profiles.

| Mode | Local speakers on | Local speakers off |
| --- | --- | --- |
| **Fast** | Transcribe in roughly 30-second chunks while identifying speakers locally. Add labels to the preview when ready. | Use the same short chunks and keep any provider labels. |
| **Precise** | Wait for denser speaker analysis, then send one request per detected turn, splitting turns longer than 12 minutes. | Send consecutive chunks of up to 12 minutes and keep any provider labels. |

Choose **Fast** for an early preview. It includes silence and looks for quiet cuts near the end of each chunk. **Precise** can help when a text-only model combines different speakers in one sentence. A conversation with frequent interruptions can produce hundreds of requests. Check the provider's duration limits, pricing and rate limits before choosing this mode.

## Read progress

- The recording list summarizes both stages when local speakers are enabled. Transcription contributes two thirds and speaker analysis one third. Percentages describe completed work. Remaining time varies with the model, server and recording.
- Select the recording for separate progress bars, elapsed time and the completed part or turn count. A moving bar means the current stage has no measurable percentage yet. The first local segmentation pass can take a while on long recordings.
- Text appears in audio order. Later parts can finish while an earlier request is still pending. Labels may arrive after the text. **≈** marks estimated timing. [Review how Finch assigns speakers](diarization.md#how-finch-assigns-text).
- Wait for completion before exporting or generating notes from the new transcript. The preview is provisional. Finch replaces the saved transcript only on success.

## Cancel and retry

Finch permits one active job per recording. Across recordings, it allows up to four remote speech requests and one loopback speech request at a time. It retries connection failures and HTTP 429, 500, 502, 503 and 504 responses up to twice. Rate limiting reduces concurrency for that job. A numeric `Retry-After` longer than 60 seconds ends the attempt.

**Cancel** stops new uploads. The provider may still bill received requests, and a native speaker pass already in progress may finish locally. After an interruption or failure, start transcription again with the same profile to reuse matching completed parts. Finch checks the audio, profile ID, model, endpoint, format, mode, transcript language, local labeling and part boundaries. Changing these can require new requests.

A successful transcription clears partial results. Transcribing again after success sends audio again, even if Finch can reuse local speaker analysis. Replacing the audio or deleting the recording clears both caches.

See [connection troubleshooting](quickstart.md#troubleshoot-a-connection) and [measured performance](performance.md).
