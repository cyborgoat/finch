Finch 0.0.12 keeps spelling matches visible for review, centers the playing transcript segment and makes update checks more reliable.

## Check spelling locally

- Choose **Check spelling** or type “Check Spelling” in Chat. Finch shows local matches without waiting for a model to start the check. Chat still requires a configured model.
- Possible matches, including words that could be valid names, start unchecked in a separate group. Select the changes you want to apply.
- Choose **Check context with AI** to review uncertain matches. Your local results stay visible even if the model disagrees or stops responding. For a full review, ask “Check the entire transcript for misspellings.”
- Preview up to 12 replacements at once by entering pairs such as `Finhc → Finch` on separate lines. Chat can also look up several terms and spelling variants together.

## Follow playback and check for updates

- Select **Follow playback** to center the current segment. Finch keeps it centered as playback advances until you scroll away.
- **Check for updates** now uses the system proxy and tries a second GitHub endpoint if the first check fails. If both fail, the message includes a [manual download link](https://finch.x21labs.com/#download).

[Transcript corrections](https://github.com/x21labs/finch/blob/v0.0.12/docs/features.md#correct-a-transcript) · [简体中文指南](https://github.com/x21labs/finch/blob/v0.0.12/docs/zh-CN/features.md)

## Before updating

**Back up your library and finish pending work first.** If you are upgrading from a version earlier than 0.0.11, review the [library and profile changes in 0.0.11](https://github.com/x21labs/finch/releases/tag/v0.0.11) before installing.

## Downloads

- **[Download for Mac](https://github.com/x21labs/finch/releases/download/v0.0.12/Finch.dmg)** — Open the DMG and drag Finch to Applications. Works on Apple Silicon and Intel Macs with macOS 14.2 or later.
- **[Download for Windows](https://github.com/x21labs/finch/releases/download/v0.0.12/Finch-0.0.12-x64-setup.exe)** — Run the installer on Windows 10 or 11 (x64).

You may see a security warning. The Mac app is unnotarized and the Windows installer is unsigned.
