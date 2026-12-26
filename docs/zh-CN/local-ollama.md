# 用 Ollama 离线使用 Finch

[English](../local-ollama.md) · [使用文档](README.md)

安装好应用并下载模型后，一台 Mac 或 Windows 电脑就能完成录音、转写、区分说话人、生成笔记和对话。Finch 自己运行说话人模型，Ollama 在本机运行语音模型和语言模型。两种配置可以共用一个 Ollama 服务。

语音模型接收 WAV 音频。笔记生成会用到转写、模板和写作偏好。[对话](features.md#ask-about-a-recording)会用到问题、相关历史和指定范围内的转写或笔记。要让这些资料只在本机处理，请核对两项配置的地址和模型。

## 支持的音频格式

Finch 可直接导入 WAV、MP3、M4A、WebM、OGG 和 FLAC，单个文件不超过 8 GiB 和 6 小时。内置 FFmpeg 会在本机生成 16 kHz 单声道 WAV 副本，保留原文件。Ollama 收到的是 WAV。音频可导出为 WAV，转写可导出为 TXT，笔记可导出为 Markdown。

## 1. 启动服务

安装并打开 [Ollama](https://ollama.com/download)。在 macOS 终端或 Windows PowerShell 中执行以下命令。

```sh
ollama --version
ollama list
```

能看到列表就说明服务可用，即使列表为空也没关系。如果无法连接且桌面版 Ollama 未运行，请执行 `ollama serve`，保持窗口打开，另开一个终端继续操作。端口已被占用通常表示已有服务在运行。Finch 会通过 HTTP API 加载模型，无需启动 `ollama run` 交互式对话。

## 2. 下载两个模型

```sh
ollama pull frozenlab/qwen3-asr:0.6b
ollama pull qwen2.5:7b
ollama list
```

- [Qwen3 ASR 0.6B](https://ollama.com/frozenlab/qwen3-asr:0.6b) 约 1 GB，用于语音转写。
- [Qwen2.5 7B](https://ollama.com/library/qwen2.5:7b) 约 4.7 GB，用于对话、摘要、待办事项和跟进邮件等。

已有模型可跳过下载，也可以换用支持对应接口的其他模型。请从 **NAME** 列复制完整名称，包括冒号后的标签。离线使用时务必选择已下载的本地模型。通过本机服务调用云端模型仍可能需要联网。

## 3. 确认 Base URL

在同一台电脑上打开 [Ollama 模型列表](http://127.0.0.1:11434/api/tags)，确认能看到刚下载的模型。若改过端口，请用服务启动信息或配置中的实际端口替换 `11434`。

保留协议、地址和端口，将 `/api/tags` 换为 `/v1`。默认地址为 `http://127.0.0.1:11434/v1`。如果端口是 `11500`，则填 `http://127.0.0.1:11500/v1`。使用回环地址 `127.0.0.1` 可以把请求发往本机。Finch 会自行添加操作路径。

## 4. 在 Finch 中添加配置

打开 **设置 → 语音模型 → 添加配置**，按下表填写，点击 **测试连接**，成功后选择 **保存并使用**。再到 **设置 → 语言模型 → 添加配置** 完成第二项。

| 字段 | 语音模型（ASR） | 语言模型（LLM） |
| --- | --- | --- |
| 配置名称 | 本机转写 | 本机笔记 |
| Base URL | `http://127.0.0.1:11434/v1` | `http://127.0.0.1:11434/v1` |
| Model ID | `frozenlab/qwen3-asr:0.6b` | `qwen2.5:7b` |
| API key | 留空 | 留空 |
| 处理模式 | Fast | — |
| Response format | 模型默认 | — |
| API format | — | OpenAI Chat Completions |

语音测试会将内置的半秒 WAV 发到 `/audio/transcriptions`。正式转写时使用 multipart 表单上传 WAV。语言模型测试会向 `/chat/completions` 发送简短提示。首次加载模型可能较慢。上述配置无需 OpenAI 账号或密钥。

到 **设置 → 说话人** 打开 **在本机区分说话人**，也可以[录入个人声纹](voiceprint-profiles.md)。这两项由 Finch 本身完成，无需另配 Ollama 模型。

## 5. 验证离线工作流程

1. 确认「本机转写」和「本机笔记」均标为 **使用中**。已有的远程配置仍可切换，操作前请核对当前选项。
2. 保持 Ollama 运行，断开互联网。录制并保存一句测试语音，例如「小林会在周四前发出通知」。
3. 点击 **转写**，核对结果。Fast 模式下，说话人标签可能稍后出现。
4. 打开 **笔记 → 新建笔记 → 选择模板**，选择待办事项模板，点击 **生成笔记**。检查笔记是否包含任务和期限。
5. 打开 **对话**，确认目标为本机 Ollama，问「小林什么时候发通知？」对照引用的转写或笔记检查回答。
6. 运行 `ollama ps` 查看已加载的模型。空闲后模型可能退出内存，磁盘上的文件仍然保留。

还可以按 [Ollama 本地模式说明](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)关闭云端模型和网页搜索，然后重启 Ollama。这会影响共用该服务的所有应用。Finch 仍可以切换到单独配置的远程服务。

## 常见问题

| 现象 | 解决办法 |
| --- | --- |
| 无法连接 | 启动 Ollama，使用配置中的主机和端口检查模型列表。 |
| 404 | 核对完整模型标签。Base URL 应以 `/v1` 结尾，去掉 `/audio/transcriptions`、`/chat/completions` 或 `/api/chat`。 |
| 能对话，无法转写 | 确认 Ollama 版本和语音模型支持向 `/v1/audio/transcriptions` 上传 multipart WAV。示例在 0.40.22 上测试过。先试 **模型默认** 和 **Fast**。 |
| 长会议遗漏细节 | 用 `@` 引用笔记、指定时间范围或要求全文审阅。用 `ollama ps` 查看上下文长度。内存和模型允许时可以增大上下文。 |
| 第一次请求很慢 | 加载模型需要时间。内存有限时试试更小的模型，两次请求之间保持服务运行。 |

<a name="optional-longer-context-for-notes-and-chat"></a>

### 为笔记和对话增大上下文

Finch 默认自动检测。如果服务没有报告上下文长度，可手动将 Finch 的上限设为模型实际加载的长度。下面的示例将模型上下文设为 32,768 个 token。把以下内容保存为纯文本文件 `Modelfile`，并按需替换模型名。

```text
FROM qwen2.5:7b
PARAMETER num_ctx 32768
```

在该目录执行 `ollama create finch-notes -f Modelfile`。把 `ollama list` 中显示的新名称填入语言模型配置，测试并保存。更长的上下文需要更多内存。详见 [Ollama Modelfile 参考](https://docs.ollama.com/modelfile)。

[其他 API 配置](quickstart.md) · [长录音](long-audio.md) · [本地性能测试（英文）](../performance.md)
