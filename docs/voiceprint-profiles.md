# Personal voiceprint

English · [简体中文](zh-CN/voiceprint-profiles.md)

Finch keeps one optional voiceprint on this computer. It works across speech profiles in both Fast and Precise modes. You can separate speakers without enrolling.

## Enroll and check a match

1. Enter a name in **Settings → General → Your name** or leave it blank to use **Me**. Finch also includes your name in requests to your language model when you generate a meeting summary.
2. Open **Settings → Speakers** and enable **Separate speakers on this device**. Choose **Record my voice** and speak alone into the microphone for 10–15 seconds. The sample stops automatically. You can also choose **Use sample** or **Cancel**.
3. Enable labeling of matching turns. Choose **Transcribe** on a recording to try matching. Finch compares voices locally and sends audio to the selected speech service for transcription. Review your labeled turns by playing them back.

The app compares your sample with speech from each locally detected speaker. It applies your name only when the best match clears both a similarity threshold and a margin over the next candidate. Short turns, background noise and overlapping voices can cause missed or incorrect matches. Click a speaker name to correct it within the recording.

## Replace, disable or remove

In **Settings → Speakers**, turn off matching to keep your enrollment for later. **Replace voiceprint** records a new sample. **Remove** deletes the stored voiceprint. If an embedding model update shows **Re-record required**, enroll again to use the new model.

Replacing or removing the voiceprint invalidates cached speaker analysis. Changes apply to future analyses. Previously saved transcripts, notes and exports keep their existing names. Running transcription again can incur API charges.

## What stays on this computer

Finch deletes the enrollment clip after processing and stores the resulting numeric voice embedding in macOS Keychain or Windows Credential Manager. The enrollment clip and embedding stay local. Normal transcription sends the recording, including your speech, to the selected speech API. Generating notes or asking a question in Chat sends speaker names in the transcript to the language model. Chat also includes names in saved notes and the conversation history.

See [speaker separation](diarization.md) and [API profiles](quickstart.md#manage-api-profiles).
