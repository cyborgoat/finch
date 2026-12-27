<div align="center">
<img src="public/finch.svg" alt="Finch" width="96" />

# Finch

[English](README.md) · 简体中文

在 macOS 和 Windows 上录音、转写、记笔记。
</div>

Finch 是一款基于 Tauri 2 的开源桌面应用。录音库保存在你的电脑上。你可以录制麦克风、系统声音或两者，在录音时单独静音任一音源，也可以直接导入音频文件。回听、剪辑和撰写 Markdown 笔记都能离线完成。

[中文官网](https://finch.x21labs.com/zh-CN) · **[下载 Mac 版](https://github.com/x21labs/finch/releases/latest/download/Finch.dmg)** · **[下载 Windows 版](https://github.com/x21labs/finch/releases/latest)** · [安装指南](docs/zh-CN/quickstart.md#install-a-release) · [使用文档](docs/zh-CN/README.md)

## 第一次使用

在 **Settings → General → Interface language** 选择 **简体中文**。界面语言、转写语言和笔记语言可以分别设置。

1. 选择 **录音** 或 **导入**。录音时点击 **最小化**，即可在其他应用上方使用[悬浮计时器](docs/zh-CN/features.md#record-or-import)。停止后试听，再选择 **保存到本机**。
2. 打开 **设置 → 语音模型 → 配置指南**。选择本地或托管服务，填入 Base URL、Model ID 和服务要求的 API key，点击 **保存并使用**。
3. 在已有录音上点击 **转写**，或为新音频选择 **保存并转写**。Fast 模式会先显示文字，再补上说话人。引用发言前，请回听原声核对。
4. 打开 **笔记 → 新建笔记**，从空白笔记开始，或生成摘要。生成 AI 笔记前，请在 **设置 → 语言模型** 添加配置。你可以使用八种内置模板，也可以[自建模板](docs/zh-CN/features.md#make-a-template)。
5. 给重要片段[加旁注](docs/zh-CN/features.md#annotate-a-recording)，在转写或笔记旁打开对话，向 Finch [提问](docs/zh-CN/features.md#ask-about-a-recording)或[审阅 AI 修改建议](docs/zh-CN/features.md#review-ai-edits)。点击引用回听原话或打开笔记。通过[标签页和历史](docs/zh-CN/features.md#manage-chat-tabs)继续之前的对话。

在 **设置 → 存储** 可以[新建、迁移或切换录音库](docs/zh-CN/quickstart.md#choose-a-data-folder)。各录音库分别保存录音、转写、笔记、对话和模型配置。

## 模型与隐私

**转写会把音频发送到你选择的语音 API。** AI 笔记和对话共用当前语言模型。生成笔记时，模型会收到转写、模板和相关写作偏好。对话会发送问题、来源信息、相关历史消息及允许范围内的片段。输入 `@` 可引用已保存的笔记，指定草稿时也会发送草稿正文。全文审阅可能分批发送所有允许的内容。一次操作可能产生多次 API 请求和费用。

两类服务都可以按需配置。Finch 自带在本机 CPU 上运行的说话人区分模型，也支持[保存多位说话人的声纹](docs/zh-CN/voiceprint-profiles.md)。要完全离线使用，请按 [Ollama 本地配置指南](docs/zh-CN/local-ollama.md)下载语音和语言模型。也可以查看 [OpenRouter 等服务的配置示例](docs/zh-CN/quickstart.md#connect-a-speech-api)。

## 处理长会议

**Fast** 一边在本机区分说话人，一边按录音顺序显示转写。开启本机区分后，**Precise** 会先分析发言轮次，再逐段请求转写。每个语音配置可以单独[选择模式](docs/zh-CN/long-audio.md)。

在一次 M5 Pro 和本地 Ollama 的 Fast 测试中，将公开的四人对话片段循环至 30 分钟，处理用时约 42 秒。实际耗时受录音长度、发言重叠、服务器负载和模型影响。详见[性能测试条件与复现步骤（英文）](docs/performance.md)。

## 从源码运行

安装 Node.js 22.12 或更高版本、稳定版 Rust 和 [Tauri 系统依赖](https://v2.tauri.app/start/prerequisites/)。macOS 14.2 及以上需要 Xcode。Windows 10/11 x64 需要 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

在仓库根目录运行以下命令。

```sh
npm ci
npm run tauri dev
```

以后只需运行 `npm run tauri dev`。Tauri 会在端口 2001 启动 Vite，准备 FFmpeg 并打开桌面窗口。单独运行 `npm run dev` 只会启动 Vite。参见[本地构建与测试](docs/zh-CN/quickstart.md#build-and-test)和 [GitHub Actions 发布流程（英文）](docs/releases.md)。

React 客户端在 [src/](src/)，Rust 核心在 [src-tauri/](src-tauri/)，官网在 [website/](website/)。另见[模块索引（英文）](docs/modules.md)和 [MIT 许可证](LICENSE)。
