# 在本机区分说话人

[English](../diarization.md) · [使用文档](README.md)

**设置 → 说话人 → 在本机区分说话人** 默认开启。选择 **转写** 或 **保存并转写**，Finch 会在本机区分声音，由所选语音服务把音频转成文字。要让两个步骤都离线运行，请[配置本地语音模型](local-ollama.md)。

无论界面语言如何，未命名的声音统一显示为 **Speaker 1**、**Speaker 2** 等。点击时间戳旁的标签，输入姓名，选择 **保存** 或按回车键。比如 **Speaker 1** 和 **Speaker 3** 都是小林，分别输入 **小林** 即可将发言自动归到同一姓名下。10 秒内可以撤销上一次操作。

更改姓名会更新这条录音中所有同名发言。也可以打开 **说话人** 编辑姓名。没有标签的片段只会单独命名。命名不会更改音频或已保存的声纹。如需在其他录音中识别此人，可以[保存声纹](voiceprint-profiles.md)。

长录音每次分析 15 分钟，边界处保留重叠音频，并跨时间段比较声音样本。样本过短或难以区分时，同一个人可能获得新的编号。引用前请核对姓名。

<a name="how-finch-assigns-text"></a>

## 如何将文字分配给说话人

**Fast** 同时请求语音服务并在本机分析声音。转写按录音顺序显示。如果声音分析稍后完成，Finch 会在预览中补上说话人标签。

1. 优先使用覆盖全文的逐词时间戳。时间戳不完整时，依次改用带时间的片段或每块音频的完整文本，以免遗漏文字。
2. 对照本机检测到的发言时间。如果一段文字中有多人发言，Finch 会结合每个人的发言时长、附近的标点和词语边界估算切分位置。无法切分时，归给时间重叠最多的人。
3. 时间和发言归属可能有偏差。多人抢话或互相打断时，尤其需要回听核对。

**Precise** 会先进行更细致的本机分析，逐次转写检测到的发言。两种模式使用相同的内置模型，都支持个人声纹匹配。说话人姓名可能出现在导出内容和 AI 笔记请求中。参见[模式选择和服务端标签](long-audio.md#choose-a-processing-mode)。

## 复用本机分析

同一条录音可以复用匹配的发言分段和手动重命名结果。音频、模型清单、处理模式、声纹、匹配设置或显示姓名变化时，Finch 可能重新分析并重新分配编号。模型按需加载。首次检测可能需要分析整条录音后才能显示进度百分比。参见[性能测试（英文）](../performance.md)。

<a name="updating-the-models"></a>

## 更新内置模型

[模型清单](../../src-tauri/models/manifest.json)记录了来源、SHA-256、版本和阈值。两个 ONNX 文件随应用分发。[sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/models.html) 运行 pyannote segmentation 3.0 INT8 和 [3D-Speaker ERes2Net Base](https://github.com/modelscope/3D-Speaker)。

1. 选择兼容 16 kHz 的分段模型或声纹特征模型，核对来源和再分发条款。替换 ONNX 文件并更新 `src-tauri/models` 中的许可声明。
2. 更新清单中的版本、来源、名称和实际文件的 SHA-256。macOS 用 `shasum -a 256`，Windows 用 `Get-FileHash -Algorithm SHA256`。更换声纹特征模型后需要重新录入声纹。
3. 在仓库根目录执行 `node scripts/sidecar.mjs` 和 `cargo test --manifest-path src-tauri/Cargo.toml speakers::tests::model_smoke`。仅在需要变更运行库时更新 sherpa-onnx 依赖和 Cargo 锁文件。
4. 用有代表性的会议检查人数、时间和误匹配。提高聚类阈值通常会合并更多声音。提高匹配阈值或前两名所需的分差，个人匹配会更保守。修改后重新构建应用。
