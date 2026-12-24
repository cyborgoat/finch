# Finch engineering guidelines

## Efficiency

Treat efficiency as a primary design and review criterion alongside accuracy, privacy and reliability. Evaluate the cost of completing the user's task, including preprocessing, tool calls, retries and background work.

- **Transcription.** Measure time to first usable text, total processing time, request count and uploaded audio duration. Follow the [30-minute meeting targets](docs/performance.md) of first text within one minute and completion within five. Avoid redundant decoding and uploads. Check quiet speech, word boundaries, timestamps and speaker attribution when changing the pipeline.
- **LLM calls.** Track time to first visible answer, total latency, request count and input/output tokens. Include intermediate calls and retries. Prefer deterministic local work for search, matching and validation. Send only relevant context for targeted tasks and preserve coverage for full reviews and summaries.
- **Tools and retrieval.** Use direct lookups for known segments and indexed search for variants. Reuse matching results within the selected source scope and revision. Bound tool rounds and result sizes, stop repeated reads and avoid rescanning a transcript for each match. Check tool calls, passages read and relevant matches missed.
- **Resource use.** Keep the UI responsive on long recordings. Bound memory, concurrency and retries, respect provider limits and stop pending work on cancellation. Reuse valid caches without reviving canceled jobs.
- **Evidence.** For changes likely to affect performance, compare the relevant metrics before and after on the same representative input, model and hardware. Separate fresh runs from cached runs. Report material tradeoffs and any unmeasured claims. Prefer focused fixtures or mock request counts when a live benchmark would be costly.

## Desktop UX

- Show a setup warning once, next to the setting that creates the risk. Saving acknowledges the current configuration. For remote HTTP, warn only while adding a model profile or changing its Base URL. Keep saved profiles quiet across restarts.
- Keep endpoint details and routine explanations of data sharing, cost and processing in Settings or inside model menus. Show only the model name on the closed Chat selector. Check tooltips and accessible labels for repeated warnings too.
- Keep actionable feedback where users need it. Preserve errors, recording alerts, incomplete results, unsaved changes, confirmation before destructive actions and explicit certificate decisions. Use a single inline notice when a decision is required.
- Keep common actions visible and group secondary actions in contextual menus. Avoid duplicate controls. Use persistent field labels and short placeholders that add an example or help with the next step.
- Translate navigation, ordinary actions and instructions. Keep distinctive feature names and technical terms in English in both locales. Use the shared labels in `src/desktop/labels.ts`.

## Verification

For routine UI changes, run focused checks and briefly inspect affected screens in English and Chinese when useful. Expand coverage for significant risk, a concrete failure or an explicit request. Avoid unrelated test runs and elaborate temporary harnesses.
