Finch 0.0.10 lets you apply corrections while spelling checks continue and makes it easier to follow work across recordings.

**Updated installers.** If you installed the original 0.0.10 build, download and install it again to get the new spelling timeout controls. The version number is unchanged.

## Check spelling in Chat

- Choose **Check spelling**, add optional instructions, then send. You can also ask in English or Chinese, including corrections like “It’s spelled Acme.”
- **Apply selected** updates the transcript immediately. Keep reviewing new suggestions as they arrive. Use **Stop** in Chat to end a running check.
- Finch checks smaller groups of ambiguous matches and gives slow models time to finish while they’re making progress. If a reply skips matches, Finch keeps valid decisions and retries the unresolved ones.
- Active model output keeps the check running. After 3 minutes without progress, Finch asks whether to continue or stop and keep the results so far. Change the interval under **Settings → Language models → Edit → Advanced settings → Spelling check idle timeout**.
- If checking still falls short, Chat shows how many matches remain unchecked and why. **Retry spelling check** starts a fresh check against the current transcript.

## Follow work across recordings

- Chat shows its current step in the message list. Use the **Processing** filter and the spinner beside another recording to return to its active chat.
- Finch asks before cancelling transcription, summaries or note generation and discarding progress. A failed job keeps matching completed steps for recovery.
- Chat retries a missing tool call once for exact counts, quotations and speaker statistics. If the model still can’t run the lookup, Finch explains the problem.

[Transcript corrections](https://github.com/x21labs/finch/blob/v0.0.10/docs/features.md#correct-a-transcript) · [Chat](https://github.com/x21labs/finch/blob/v0.0.10/docs/features.md#ask-about-a-recording) · [Long recordings and recovery](https://github.com/x21labs/finch/blob/v0.0.10/docs/long-audio.md)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.10/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.10/Finch-0.0.10-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
