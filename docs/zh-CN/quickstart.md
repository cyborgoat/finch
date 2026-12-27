# 安装与配置 Finch

[English](../quickstart.md) · [使用文档](README.md)

<a name="install-a-release"></a>

## 安装与更新

- **[下载 Mac 版](https://github.com/x21labs/finch/releases/latest/download/Finch.dmg)**。打开 DMG，将 Finch 拖到「应用程序」。同一个安装包支持 Apple 芯片和 Intel 处理器，要求 macOS 14.2 或更高版本。
- **[下载 Windows 版](https://github.com/x21labs/finch/releases/latest)**。在发布页下载 `Finch-<版本号>-x64-setup.exe`，在 Windows 10 或 11（x64）上运行。

Windows 安装程序尚未签名。Mac 版使用临时签名，尚未通过 Apple 公证。如果 macOS 提示无法验证 Finch，请先确认下载来源可信，再按以下步骤操作。

1. 从「应用程序」打开一次 Finch，关闭验证提示。
2. 打开 **系统设置 → 隐私与安全性**，向下滚动到安全性区域，在 Finch 旁点击 **仍要打开**。
3. 点击 **打开** 确认。如果找不到该选项，请再次从「应用程序」打开 Finch，然后回到「隐私与安全性」。

如果 macOS 提示应用已损坏或会对电脑造成伤害，请停止安装并阅读 [Apple 安全警告说明](https://support.apple.com/zh-cn/102445)。

选择 **设置 → 关于 → 检查更新** 可查询新版本。点击 **查看下载** 打开[官方下载页](https://finch.x21labs.com/zh-CN#download)。替换 Mac 应用或运行 Windows 安装程序前，请先保存工作并退出 Finch。

安装后可以直接选择 **录音 → 开始录音**，点击 **最小化** 使用[悬浮计时器](features.md#record-or-import)。选择 **停止并预览**，试听后点击 **保存到本机**。也可以直接导入文件。转写、生成笔记和对话需要下文介绍的模型配置。

<a name="run-from-source"></a>

## 从源码运行

安装 Node.js 22.12 或更高版本、稳定版 Rust 和 [Tauri 系统依赖](https://v2.tauri.app/start/prerequisites/)。macOS 14.2 及以上需要 Xcode。Windows 10/11 x64 需要 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

在仓库根目录运行以下命令。

```sh
npm ci
npm run tauri dev
```

之后运行 `npm run tauri dev` 即可。桌面程序会在端口 2001 启动 Vite。单独运行 `npm run dev` 无法访问本机录音库。要完全离线使用，请参阅 [Ollama 本地配置](local-ollama.md)。

<a name="choose-a-data-folder"></a>

## 选择数据文件夹

默认录音库位于系统的应用数据文件夹。打开 **设置 → 存储** 可查看完整路径、录音数量、总时长以及数据库、音频和临时文件占用的空间。**打开文件夹** 会在访达或文件资源管理器中显示当前录音库。

1. 结束录音、转写和对话请求，保存或放弃待处理的修改。未发出的对话草稿只保存在内存中，重启后会消失。
2. 点击 **选择文件夹…**，选择可信、私密且可写的空文件夹，或包含 `library.sqlite` 和 `audio/` 的已有 Finch 文件夹。
3. 核对原文件夹和目标路径，选择操作后确认。切换完成后 Finch 会重启。

| 操作 | 结果 |
| --- | --- |
| 全新开始 | 在空文件夹中新建录音库。原文件保留在原处。 |
| 迁移录音库 | 复制并验证录音、转写、笔记、对话、设置、模板和模型配置。原库保留为独立备份。请在新库中重新填写 API key。声纹仍归原库使用，请在新库中重新录入。 |
| 切换并重启 | 打开已有录音库，两个库的内容互不合并，也不会相互覆盖。 |

可以选择默认文件夹，或在 **最近使用的录音库** 中切回原库。Finch 最多记住另外五个自定义路径。各库的修改不会同步。

使用外接硬盘时，请保持连接。若启动时找不到录音库，请重新连接并点击 **重试**，也可以选择其他文件夹或恢复默认路径。打开前，请先关闭使用同一录音库的其他 Finch 实例。

<a name="manage-api-profiles"></a>

## 管理模型配置

语音模型（ASR）将音频转成文字。语言模型（LLM）负责生成笔记和回答问题。两者独立选择，例如可以在本机转写，再用托管服务生成笔记。

打开 **设置 → 语音模型** 或 **设置 → 语言模型**，选择 **配置指南**。选择 Ollama、托管 API 或兼容服务器后，点击 **填入新配置** 可把示例填入空白表单。此操作不会保存或发送请求。编辑已有配置时仍可查看指南，自动填充会暂时禁用。

- 手动设置时，点击 **添加配置**，输入同类配置中唯一的名称、Base URL、Model ID 和所需的 API key，选择 **保存并使用**。
- 当前配置标为 **使用中**。点击另一张配置卡或聚焦后按 Enter 或空格键即可切换。也可以在试听新录音、转写已有录音、创建 AI 笔记或对话时切换。语言模型切换会影响之后的笔记和对话。
- **编辑 → 保存更改** 保留当前选择。复制配置时不会复制密钥和证书例外。相同 Base URL 可以对应不同密钥。编辑时可以查看刚输入的密钥。
- 删除配置也会删除对应密钥。如果删除当前配置，Finch 会从剩余配置中选择最近使用的一项。

<a name="connect-a-speech-api"></a>

## 连接语音模型

Finch 会在 Base URL 后添加 `/audio/transcriptions`。请将完整模型标识填入 Model ID，配置名称可自定。建议先在 **高级设置 → Response format** 中选择 **模型默认**。

| 服务 | Base URL | Model ID | API key |
| --- | --- | --- | --- |
| OpenRouter Qwen3 ASR | `https://openrouter.ai/api/v1` | `qwen/qwen3-asr-1.7b` | OpenRouter 密钥 |
| 本机 Ollama | `http://127.0.0.1:11434/v1` | `frozenlab/qwen3-asr:0.6b` | 留空 |
| OpenAI | `https://api.openai.com/v1` | 账号已开通的转写模型 | OpenAI 密钥 |

服务器需要支持以 multipart 表单上传 WAV 和模型标识。只接受 base64 JSON 音频或交互式对话的接口无法直接使用。Ollama 示例已在 0.40.22 上测试，请用 `ollama list` 核对本机模型标签。OpenRouter 需要用自己的账号测试连接。

**处理模式** 默认为 **Fast**。启用本机区分说话人时，**Precise** 会逐次发送每段发言。详见[模式、请求次数和时间戳](long-audio.md)。

若服务支持，可选择 `verbose_json` 获取时间戳、`diarized_json` 获取说话人分段、`text` 获取纯文本。若希望采用服务端的说话人标签，请关闭 **设置 → 说话人 → 在本机区分说话人**。服务端标签仅在单次请求内有效。

<a name="connect-a-language-model"></a>

## 连接语言模型

在 **设置 → 语言模型** 中，默认的 OpenAI Chat Completions 会在 Base URL 后添加 `/chat/completions`。使用 Anthropic 原生接口时，选择 **API format → Anthropic Messages** 并填入 `https://api.anthropic.com`，Finch 会添加 `/v1/messages`。

新配置默认自动设置以下参数。打开 **编辑 → 高级设置** 可手动调整。点击 **恢复自动设置** 后保存即可还原。首次使用时 Finch 会查询缺失的限制。**测试连接** 可立即查询，保存配置后保留结果。

- **Context window (tokens)** 使用检测到的完整上下文长度。若服务没有公布上限，对话按 262,144 个 token 估算，AI 笔记从 32,768 开始。若服务器提示实际上限更小，笔记会自动缩减。此设置不会改变服务器配置。参见 [Ollama 上下文设置](local-ollama.md#optional-longer-context-for-notes-and-chat)。
- **Max output tokens** 在扣除输入后尽量使用服务公布的输出额度。未知时，OpenAI 兼容服务自行决定最终回答长度，Anthropic Messages、工具选择、分批审阅和 AI 笔记默认使用 8,192 个 token。空间允许时可使用更高的明确上限。压缩笔记重试时最多可用 16,384 个 token。
- **Thinking effort** 默认由模型决定最终回答的推理强度。内部选材、审阅、提取和合并等步骤会在服务支持时降低强度。如果模型拒绝自动设置的推理强度，Finch 会移除该参数后重试。需要限制输出时，OpenAI 服务必须支持 `max_completion_tokens`，Anthropic 使用 `max_tokens`。仅在模型和网关支持时手动指定强度。推理也占用输出额度。

[对话](features.md#ask-about-a-recording)中点击发送按钮旁的模型名，可核对地址或切换配置。转写和生成笔记会在你选择操作后开始。对话会发送问题、来源信息、相关历史消息和所需片段。输入 `@` 可以优先引用已保存的笔记。全文审阅可能分批发送允许范围内的全部内容，并产生多次费用。切换服务商后，后续请求可能把相关历史消息发给新服务商。

<a name="test-and-save"></a>

## 测试并保存

优先使用 HTTPS。远程 HTTP 连接会明文传输密钥及发送的音频、转写、笔记或消息。如内部服务只能用 HTTP，请仅在可信网络上使用，明确写出协议，例如 `http://inference.internal:8000/v1`。添加或更改远程 HTTP 地址时，Base URL 旁会显示提示。保存即表示已知悉该地址的风险。测试成功不会消除提示。Finch 直连 HTTP 和回环地址，不跟随重定向。

**测试连接** 会发送内置的半秒音频或简短文字，服务商可能收费。按钮旁显示状态、耗时和模型报告的限制。出现证书提示时请核对身份。连接成功后仍需单独保存配置。

密钥保存在 macOS 钥匙串或 Windows 凭据管理器中。Finch 在本次运行期间为对应配置和地址复用密钥。更换地址后需要重新输入。macOS 询问钥匙串访问权限时，**始终允许** 会记住授权，单次允许可能在重启后再次询问。参见 [Apple 钥匙串说明](https://support.apple.com/guide/mac-help/kychn002/mac)。

<a name="troubleshoot-a-connection"></a>

## 排查连接问题

测试失败时可以在编辑器中选择 **复制详情**。报告包含版本、系统、API 格式、服务器来源和错误详情，不含 API key、URL 路径和请求内容。分享前请检查主机名。

| 现象 | 建议 |
| --- | --- |
| DNS 解析失败 | 确认本机可以解析主机名，必要时接入组织网络。 |
| 拒绝连接或超时 | 检查端口、服务运行状态和网络可达性。 |
| 证书警告或 TLS 错误 | 检查端口是否提供 HTTPS，证书链与主机名是否匹配。跳过验证会让冒充服务器的人有机会读取密钥和数据。保存后例外仅适用于当前地址，可重新启用验证或更改地址来恢复检查。 |
| 404 | 移除 Base URL 末尾的操作路径，核对 API 版本、Model ID 和标签。 |
| 400 或 422 | 选择 **模型默认**，确认转写接口接受 multipart WAV。 |
| 401 或 403 | 核对当前密钥和模型权限。 |
| 429 | 检查余额、配额与速率限制，稍后再试。[了解哪些已完成的片段可以复用](long-audio.md#cancel-and-retry)。 |
| 对话没有正文 | 检查来源活动和输出上限。推理可能耗尽额度。Finch 会对空回答或空审阅批次重试一次，手动重试可能再次计费。 |
| 本机连接失败 | 核对监听端口和转写接口。能对话并不代表支持音频转写。 |

<a name="build-and-test"></a>

## 构建与测试

在仓库根目录运行以下命令。服务测试使用临时回环端口，无需真实密钥。

```sh
npm run lint
npm test
npm run build
node scripts/sidecar.mjs
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

仓库包含两个 ONNX 文件，打包时会验证校验和。首次 Cargo 构建会下载配套的静态 sherpa-onnx 运行库。离线构建时用 `SHERPA_ONNX_ARCHIVE_DIR` 指向包含发布归档的目录。

Finch 使用本机 FFmpeg 导入、混音、剪辑、移除静音并转换成 16 kHz 单声道 WAV。正式版本使用仅含音频功能的 FFmpeg 9.1。在装有 Xcode 的 macOS 或配有 GCC、make、diffutils、tar、xz、curl 的 Windows MSYS2 UCRT64 环境中运行 `bash scripts/build-ffmpeg.sh` 可复现构建。脚本可接收源码包路径作为首个参数，并校验 SHA-256 和许可证。

构建依次查找 `FINCH_FFMPEG_PATH`、本机编译的二进制文件和 npm 开发版。发布时请勿使用 npm 回退版本，其 Apple 芯片版本报告了 `--enable-nonfree`。

- macOS 运行 `npm run tauri build -- --bundles app`。
- Windows 运行 `npm run tauri build -- --bundles nsis`。

生成的安装包位于 `src-tauri/target/release/bundle`。另见[发布指南（英文）](../releases.md)。
