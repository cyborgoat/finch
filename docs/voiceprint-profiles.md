# Saved voices

English · [简体中文](zh-CN/voiceprint-profiles.md)

Finch can recognize you and other people who agree to enroll. Each person has one voiceprint in the current library on this device. Use a quiet sample with just that person speaking.

## Record a sample

1. Open **Settings → Speakers → Add voice**. Choose **My voice** to use your name from General, or **New speaker** and enter a unique name.
2. For another person, confirm their permission before recording. Choose **Record a sample** and speak naturally for 10–15 seconds. Choose **Use sample**, or let Finch finish automatically at 15 seconds. **Cancel** discards the sample.
3. The first saved voice enables local speaker separation and recognition. You can turn off recognition while continuing to separate speakers.

## Use a recording

Choose **⋯ → Save voiceprint** on a transcript turn. To select audio without a transcript, open the scissors in the player, select a range and choose **Save voiceprint**.

Adjust the start and end in seconds or seek on the waveform and use **Set start here** and **Set end here**. Choose **Preview selection**. Select 4–30 seconds containing at least four seconds of clear speech. If Finch detects several voices, choose a different passage. Check the name and consent, then save. The recording and transcript stay unchanged.

## Recognize and review

With both switches enabled, Fast and Precise automatically name confident matches in future transcriptions. A match must stand out from both alternative voices and alternative speakers. Short samples, background noise and interruptions can cause missed or incorrect matches. Listen before attributing a quote.

For an existing transcript with speaker labels, open **Speakers → Identify saved voices**. Finch compares samples from the current speaker groups locally. Preview the audio for each suggestion, select matches and choose **Apply selected**. **Undo** reverses the batch for ten seconds. Individual speaker overrides are excluded. For other corrections, [assign a speaker manually](diarization.md).

## Manage your library

Use **⋯** beside a saved voice to rename, replace, disable or remove it. Replacing or removing requires confirmation. Existing transcript names and saved notes stay in place. A changed embedding model or unavailable system credential requires a new sample.

Finch stores names and profile metadata in the library. Numeric voiceprints are kept in macOS Keychain or Windows Credential Manager, scoped to this library folder. A copied or moved library needs new enrollment. Delete unwanted voiceprints before deleting a library folder. Microphone enrollment samples are deleted after processing. Enrollment and matching do not send audio or voiceprints to an API. Ordinary transcription still sends audio to your speech model. Speaker names can appear in exports and in requests for notes and Chat.
