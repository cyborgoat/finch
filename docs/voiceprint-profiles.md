# Personal voiceprint

In **Settings → General**, optionally save a display name. Open **Settings → Speakers**, choose **Record my voice**, and speak alone into the microphone for 10–15 seconds. The short recording stops automatically. You can cancel or use the sample early.

Finch deletes the enrollment clip after reading it and stores a single voice embedding in macOS Keychain or Windows Credential Manager. Neither the enrollment sample nor its embedding is sent to either provider. Normal transcription still sends the selected recording's speech to your configured API. Generated notes can include speaker names.

Matching compares the reference with speech from each locally identified speaker. Only a sufficiently strong, unambiguous match receives your name or **Me**. Review the labels before relying on them. Short speech, background noise, and overlapping voices can affect recognition.

You can disable matching, replace the profile, or remove it in **Settings → Speakers**. These changes apply to future analyses. Existing names remain in previously saved transcripts and notes. If you already previewed speakers on a recording, refresh its analysis to apply the new profile.
