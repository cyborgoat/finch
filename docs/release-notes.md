Finch 0.0.3 fixes problems with long recordings, interrupted summaries and Markdown checklists.

## AI notes

- Finch reviews long transcripts in batches, combines related findings and writes a short overview of the main outcomes. Use Chat for exact wording, timestamps and speaker details.
- If a model cuts off its response, Finch can request a shorter answer for that step. If a review stops, **Resume generation** reuses completed steps. If final writing fails, open the **Recovery draft** and retry the final step. Additional model requests may be billed.
- All eight built-in templates use the selected **Note language** throughout generation, including when Finch requests a shorter response.
- **Action items** asks for outstanding commitments and follow-ups, excluding workshop exercises, examples and completed work. New checklists omit internal priority markers. Saved notes stay unchanged.
- Chat is now the single place to ask questions and request edits to a note.

## Long recordings

- Record or import up to six hours of audio. Imported files can be up to 8 GiB.
- Finch checks available disk space during recording and saves long captures in smaller parts before joining them.

[Long recordings and retries](https://github.com/x21labs/finch/blob/v0.0.3/docs/long-audio.md) · [Notes and Chat](https://github.com/x21labs/finch/blob/v0.0.3/docs/features.md)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.3/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.3/Finch-0.0.3-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
