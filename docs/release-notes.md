Finch 0.0.5 fixes repeated output token limit errors in Notes and Chat and simplifies language model settings.

## More reliable notes and chat

- Increased the default output limit from 4,096 to 8,192 tokens when **Max output tokens** is set to **Auto**, and removed hard-coded lower caps that ignored higher configured or model-reported limits in Notes, tool selection and batch reviews.
- Raised the default context estimate for new note runs from 8,192 to 32,768 tokens when a model server does not report its limit (common with Ollama and OpenAI-compatible endpoints). Existing saved runs keep their recorded boundary on resume.
- Prevented fixed prompt overhead on short requests from inflating token estimates for the rest of a note job.
- Automatically requests lower thinking effort for internal steps (note extraction/merging, source selection and batch reviews), and falls back transparently if an endpoint rejects the auto-injected parameter or `max_completion_tokens`.
- Reports clearly when reasoning tokens exhaust the output limit before any visible answer is generated, without retrying batch reviews with the same cap.

## Simpler language model settings

- **Settings → Language models → Advanced settings** now keeps only **Context window**, **Max output tokens** and **Thinking effort**.
- Removed the manual **Output limit parameter** picker; legacy `max_tokens` compatibility is handled automatically for OpenAI-compatible gateways that require it.

[Long recordings and retries](https://github.com/x21labs/finch/blob/v0.0.5/docs/long-audio.md) · [API setup](https://github.com/x21labs/finch/blob/v0.0.5/docs/quickstart.md)

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.5/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.5/Finch-0.0.5-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
