Finch 0.0.4 gives you more control over meeting summaries and speeds up note generation for long recordings.

## Choose how much detail to keep

In **Settings → Notes**, choose a **Summary style**. Finch uses it when reviewing the transcript, combining findings and writing the meeting summary.

- **Concise** gives you a brief overview and up to five key outcomes.
- **Balanced** is the default. It starts with a short overview, then groups decisions, next steps, owners, dates and open questions by topic.
- **Detailed** also explains the reasoning, alternatives, trade-offs and risks discussed in the meeting.

The meeting summary preview reflects your style, note language and choice of bullets or paragraphs. Other templates keep their own structure. Existing notes stay unchanged.

## Faster notes for long recordings

- Finch can review and combine up to four batches at once on remote models across all note templates. It assembles the findings in transcript order. Models on localhost still process one request at a time.
- If the provider rate-limits a request, Finch shows a waiting message, follows the provider’s retry interval and reduces concurrency. It retries the affected batch once if the request budget allows.
- **Resume generation** reuses completed batches after an interruption, even when they finished out of order. Additional model requests may be billed.

[Long recordings and retries](https://github.com/x21labs/finch/blob/v0.0.4/docs/long-audio.md) · [Notes and Chat](https://github.com/x21labs/finch/blob/v0.0.4/docs/features.md)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.4/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.4/Finch-0.0.4-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
