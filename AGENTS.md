# Finch desktop UX

- Show a setup warning once, next to the setting that creates the risk. Saving acknowledges the current configuration. For remote HTTP, warn only while adding a model profile or changing its Base URL. Keep saved profiles quiet across restarts.
- Keep endpoint details and routine explanations of data sharing, cost and processing in Settings or inside model menus. Show only the model name on the closed Chat selector. Check tooltips and accessible labels for repeated warnings too.
- Keep actionable feedback where users need it. Preserve errors, recording alerts, incomplete results, unsaved changes, confirmation before destructive actions and explicit certificate decisions. Use a single inline notice when a decision is required.
- Keep common actions visible and group secondary actions in contextual menus. Avoid duplicate controls. Use persistent field labels and short placeholders that add an example or help with the next step.
- Translate navigation, ordinary actions and instructions. Keep distinctive feature names and technical terms in English in both locales. Use the shared labels in `src/desktop/labels.ts`.

## Verification

For routine UI changes, run focused checks and briefly inspect affected screens in English and Chinese when useful. Expand coverage for significant risk, a concrete failure or an explicit request. Avoid unrelated test runs and elaborate temporary harnesses.
