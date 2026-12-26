# Run Finch offline with Ollama

English · [简体中文](zh-CN/local-ollama.md)

You can record, transcribe, identify speakers, generate notes and ask questions about recordings on one Mac or Windows PC. After the initial installation and model downloads, the workflow works without internet access.

Finch runs the speaker models itself. Ollama runs the speech and language models locally. A speech model receives WAV audio and returns text. For notes, the language model receives the saved transcript and writing preferences. For [Chat](features.md#ask-about-a-recording), it receives the saved transcript, nonempty notes, your question and relevant history from the selected conversation. You choose each service address and model in Finch. Both profiles can share one running Ollama server.

## Supported audio formats

Import **WAV, MP3, M4A, WebM, OGG or FLAC** directly into Finch. The import limits are 8 GiB and six hours. Finch uses bundled FFmpeg to convert a copy to 16 kHz mono WAV on your computer. The original stays unchanged. Ollama receives WAV audio regardless of the input format.

The developer benchmark takes an already converted WAV because it skips the import step. Audio export is WAV only. You can also export transcripts as TXT and notes as Markdown.

## 1. Start the service

Install [Ollama](https://ollama.com/download) and open it. Open Terminal on macOS or PowerShell on Windows and run the following commands.

```sh
ollama --version
ollama list
```

If the list appears, even with no models, the service is available. If the CLI cannot connect and the desktop app is closed, run `ollama serve` in a terminal and leave it open. Use another terminal for the remaining commands. A port-in-use error usually means a server is already running.

You do not need an interactive `ollama run` chat. Finch uses the server's HTTP API to load the selected model and send each request.

## 2. Download two local models

These examples work together. You can substitute other installed models that support the corresponding API route.

```sh
ollama pull frozenlab/qwen3-asr:0.6b
ollama pull qwen2.5:7b
ollama list
```

- [Qwen3 ASR 0.6B](https://ollama.com/frozenlab/qwen3-asr:0.6b) takes about 1 GB and transcribes speech.
- [Qwen2.5 7B](https://ollama.com/library/qwen2.5:7b) takes about 4.7 GB and writes summaries, action items, decisions and follow-up emails.

Skip downloads for models you already have. Copy each full name from the **NAME** column, including the tag after the colon. Choose downloaded models for offline use. A cloud model can require internet access even when called through a local service.

## 3. Find your API base URL

Ollama normally listens on the loopback address `127.0.0.1` and port `11434`. If you changed the port, use the address shown in the server's listening message or your Ollama configuration. Use a loopback address to keep requests on this computer.

To check a default installation, open [the local model list](http://127.0.0.1:11434/api/tags) in a browser on the same device. For a custom port, substitute it in the URL. Check that the response lists the models you installed.

Keep the scheme, host and port, then replace `/api/tags` with `/v1`. For example, a service listening on `127.0.0.1:11434` has the Finch base URL `http://127.0.0.1:11434/v1`. If it listens on port `11500`, enter `http://127.0.0.1:11500/v1`. Finch adds the operation path to the base URL you supply.

## 4. Create the two profiles in Finch

Open **Settings → Speech models → Add profile** and fill in the speech column. Select **Test connection**, then **Save & use**. Repeat under **Settings → Language models → Add profile** with the language model column. The example values are editable. Finch remembers each selection independently.

| Field | Speech model (ASR) | Language model (LLM) |
| --- | --- | --- |
| Profile name | Local speech | Local notes |
| Base URL | Your local base URL from step 3 | Your local base URL from step 3 |
| Model ID | `frozenlab/qwen3-asr:0.6b` | `qwen2.5:7b` |
| API key | Leave empty | Leave empty |
| Processing mode | Fast | — |
| Response format | Model default | — |
| API format | — | OpenAI Chat Completions |

The speech connection test sends a bundled half-second WAV to `/audio/transcriptions`. During transcription Finch sends WAV files as multipart form data. The AI test sends a short prompt to `/chat/completions`. The first request may take longer as Ollama loads the model. No OpenAI account or API key is needed for these local profiles.

Under **Settings → Speakers**, enable **Separate speakers on this device**. Optionally [enroll your voice](voiceprint-profiles.md). These features run inside Finch and require no Ollama profile.

## 5. Verify offline operation

1. Check that **Local speech** and **Local notes** are both marked **Active**. Existing remote profiles remain available. Check the selection before each operation if you switch between providers.
2. Disconnect from the internet while leaving Ollama running. Record and save a short test such as “Morgan will send the announcement by Thursday.”
3. Select **Transcribe** and check the text. In Fast mode, speaker labels can appear later.
4. Open **Notes → New note → Choose a template**, select **Action items**, choose **Generate note** and check that the note captures the task and deadline. This tests both models without using a private meeting.
5. Open **Chat** and ask “When will Morgan send the announcement?” Confirm that the destination is the local Ollama server. Check the answer against the transcript or note it cites.
6. Run `ollama ps` to see recently loaded models. A model can leave memory when idle and stay installed on disk.

For an extra safeguard, you can disable Ollama cloud models and web search for **all** apps using that server. Follow [Ollama's local-only configuration](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) and restart Ollama. This setting does not prevent Finch from using a separate remote profile if you select one.

## Troubleshooting

| Issue | What to check |
| --- | --- |
| Cannot connect | Start Ollama. Verify the model list on the same host and port as your Finch profile. |
| HTTP 404 | Check the full model tag and the base URL ending in `/v1`. Remove any trailing `/audio/transcriptions`, `/chat/completions` or `/api/chat`. |
| Chat works but transcription fails | Check support for multipart WAV at `/v1/audio/transcriptions` in your Ollama version and model. The speech example was tested with Ollama 0.40.22. Use **Model default** and **Fast**. |
| Notes or Chat miss details in a long meeting | Use `@` to reference a note, ask about a specific time range or request a full review. Finch uses local keyword search when tools are unavailable and processes long reviews in batches. Check the loaded model's context with `ollama ps`. Use a larger context if the model and available memory allow it. |
| The first request is slow | Model loading takes time. Try a smaller local model if memory is limited. Keep the service running between requests. |

### Optional longer context for notes and chat

Finch defaults to Auto. When the server does not publish its context window, you can match Finch’s manual limit to your loaded model. This example uses 32,768 tokens. Save these lines in a plain-text file named `Modelfile`. Adjust the model ID to match the installed language model.

```text
FROM qwen2.5:7b
PARAMETER num_ctx 32768
```

In the directory containing that file, run `ollama create finch-notes -f Modelfile`. Copy the new name shown by `ollama list` into your **Language model (LLM)** profile, test it and save. A larger context uses more memory. See the [Ollama Modelfile reference](https://docs.ollama.com/modelfile).

[Other API profiles](quickstart.md) · [Long recordings](long-audio.md) · [Local benchmark](performance.md)
