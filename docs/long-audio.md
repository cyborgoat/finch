# Long audio

Desktop Finch accepts recordings of up to two hours. Imports also have a 500 MB input limit. Saving a recording produces a local mono WAV copy. With speaker separation enabled, Finch analyzes the entire recording locally and submits one speech request per turn, limited to 12 minutes each. This can take longer and increase costs. Turn separation off in Settings → Speakers for larger, fixed-length requests.

Provider limits vary. Chunk boundaries may interrupt speech. Local speaker identities span the recording. Provider-only speaker labels are separate per request. If a provider rejects a chunk, the job stops and preserves the previous transcript. Retry starts over.

See [recording and editing](features.md) and [provider configuration](quickstart.md).
