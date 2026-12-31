# 许可证说明 / License Notice

最后更新：2026 年 12 月 31 日

本应用（Small Talk / 闲聊）包含自有代码、本地模型与第三方开源组件，分别受以下许可约束。应用内“许可证说明”提供中英文版本。

## 应用代码

MIT License，Copyright (c) 2026 Small Talk contributors。完整文本见 [LICENSE](LICENSE)。

## 本地模型

- **Haidass Chat 2.0 146M**（英文 `DALabCommunity/Haidass-Chat-2.0-146M`，中文 `DALabCommunity/Haidass-Chat-2.0-146M-zh`）：Apache License 2.0。
- **BAAI bge-base-zh-v1.5 / bge-base-en-v1.5**（经 `Xenova` 转换为浏览器格式）：MIT License。
- **SmolLM2-135M-Instruct**（`HuggingFaceTB/SmolLM2-135M-Instruct`，int8 ONNX，小型计算模型）：Apache License 2.0。
- **SmolVLM-256M-Instruct**（`HuggingFaceTB/SmolVLM-256M-Instruct`，q4f16 ONNX，可选视觉模型）：Apache License 2.0。
- **Qwen3.5-0.8B MTP ONNX WebGPU**（`danyalmalik/Qwen3.5-0.8B-MTP-ONNX-WebGPU`，可选慢模型投机解码头）：Apache License 2.0。
- **Whisper-Base**（`onnx-community/whisper-base`，本地语音识别模型）：MIT License。
- **Kokoro-82M v1.1-zh**（`onnx-community/Kokoro-82M-v1.1-zh-ONNX`，本地中英朗读模型，q8 整型量化）：Apache License 2.0。
- **ONNX Runtime Web**（`onnxruntime-web`，慢模型 MTP 推理运行时）：MIT License。
- 模型输出不代表维护者、模型作者或原模型仓库的观点。

## 开源组件与字体

- Transformers.js (`@huggingface/transformers`)：Apache License 2.0。
- wasmoon（Lua 5.4 WebAssembly 运行时，`public/lua/glue.wasm`）：MIT License；Lua 5.4：MIT License。许可文本见 `public/lua/LICENSE-wasmoon.txt`。
- ONNX Runtime Web：MIT License。
- @uzen/kokoro-js 与 phonemizer（Kokoro 朗读运行时与音素化）：Apache License 2.0；pinyin-pro：MIT License。
- React / React DOM：MIT License。
- LangChain / LangChain Classic：MIT License。
- Radix UI、Tailwind CSS、Zustand、Zod：MIT License。
- lucide-react：ISC License。
- Geist 字体 (`@fontsource-variable/geist`)：SIL Open Font License 1.1。
- Vite、oxlint、TypeScript（仅构建开发使用）：各自 MIT / Apache-2.0 等许可。
- 内置基础知识库（`frontend/public/knowledge/guide-zh.jsonl`、`guide-en.jsonl`）：由本项目编写，MIT License。
- 唐诗宋词知识包（`frontend/public/knowledge/poetry-zh.jsonl`）：整理自 [chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)（含“水墨唐诗”与“宋词”数据），MIT License。

各组件的完整许可文本随其软件包提供，也可在对应项目源代码仓库查看。
