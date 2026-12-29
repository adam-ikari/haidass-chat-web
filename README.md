# Haidass Chat 2.0 浏览器本地版 (WebAssembly)

在浏览器里本地运行两个 146M 对话模型，无需 GPU 或推理服务器：

- 英文：`DALabCommunity/Haidass-Chat-2.0-146M`
- 中文：`DALabCommunity/Haidass-Chat-2.0-146M-zh`

模型结构为自定义 Haidass 解码器（31 层、宽度 512、8 头，QK-Norm、部分 RoPE、3 抽头 Canon 卷积、Layer-0 value residual、每头 sigmoid 门控、SwiGLU、第 2 层 bigram/trigram 查表记忆、tied lm_head）。项目包含一个把这套算子完整复刻为 Rust 并编译成 WASM SIMD 的推理引擎，权重经 int8 行量化（约 151 MB / 模型）后由浏览器流式加载进 WASM 内存，分词、推理、采样全部在本地完成。

## 运行

```bash
# 1. 下载并转换权重（默认从 hf-mirror.com 下载，输出到 web/model 与 web/model-zh）
python3 scripts/convert.py
#    也可只转换一个：python3 scripts/convert.py --model en
#    或指定镜像：HF_ENDPOINT=https://hf-mirror.com python3 scripts/convert.py

# 2. 构建 WASM 引擎（仓库已包含构建好的 web/haidass_engine.wasm，可跳过）
cd engine && cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/haidass_engine.wasm ../web/

# 3. 启动任意静态服务器（不能直接 file:// 打开）
python3 -m http.server 8080 --directory web
```

打开 `http://localhost:8080`。中文浏览器默认加载中文模型；也可用 `?model=en` / `?model=zh` 或页面右上角切换。任何静态托管（Nginx、GitHub Pages 等）均可，只要提供 `web/` 下的文件并把 `.wasm` 以 `application/wasm` 返回。

依赖：Python 3 + numpy（转换权重），Rust 1.85+ 与 `wasm32-unknown-unknown` target（构建引擎，已在本机验证 Rust 1.95）。生成的 `web/model*/` 与 `.model-cache/` 已加入 `.gitignore`，不提交大文件。

## 部署到 GitHub Pages

仓库内置 `.github/workflows/pages.yml`：推送到 `main` 或手动触发 workflow 时，CI 会重新构建 WASM 引擎、从 Hugging Face 下载并转换两个模型、将 `web/` 作为 Pages 制品发布。权重只在构建期生成，不进入 Git 仓库，因此不受单文件 100 MB 限制；站点总量约 305 MB（低于 Pages 1 GB 上限）。

- 访问地址：`https://<owner>.github.io/haidass-chat-web/`（本仓库为 `https://adam-ikari.github.io/haidass-chat-web/`），支持 `?model=en` / `?model=zh`。
- 前端全部使用相对路径，可直接在项目页子路径下运行。
- 首次部署需要启用 Pages：`POST /repos/<owner>/<repo>/pages`，请求体 `{"build_type":"workflow"}`（workflow 中的 `actions/configure-pages` 也带有 `enablement: true`）。

## 目录结构

```
engine/                 Rust 推理引擎 crate（编译为 wasm32，SIMD128）
  src/lib.rs            完整 Haidass 前向：embed、31 层、attention/KV cache、ngram、lm_head
  .cargo/config.toml    wasm32 target-feature 配置
scripts/
  haidass_common.py     架构常量、双模型注册表、safetensors 读取、int8 量化
  convert.py            从 HF 镜像下载 + 转换为浏览器 weights.bin / manifest.json
  reference.py          numpy 参考实现，用于数值校验
web/
  index.html / style.css / app.js   聊天界面、流式加载、采样、生成循环
  tokenizer.js          浏览器端 BPE 分词器（复刻 tokenizer.json）
  haidass_engine.wasm   构建产物（约 48 KB）
  model/                英文模型目录（manifest.json、tokenizer.json、weights.bin）
  model-zh/             中文模型目录
```

## 实现要点

- **权重格式**：所有矩阵（embed、qkv、o、w_gate、gate_up、down、ngram.table、ngram.proj）按行对称 int8 量化，每行一个 f32 scale；小向量（norm、canon、value_mix）保持 f32；ngram 的 bigram/trigram 索引保持 i64/i32 精确查找。头部 64 字节固定描述布局，转换脚本与引擎两侧都有校验。
- **精度校验**：与 numpy fp32 参考实现对比，英文提示词下 top-5 logits 完全一致，cosine 0.99999（int8 权重导致的 logits 平均偏差约 0.02）。
- **性能**：单线程 WASM SIMD128，测试机（Node 24 / Chromium）：prefill 约 23 ms/token，解码 35–47 tok/s；KV cache 与 `q/k/v` 中间量使用 bf16 / f32，上下文 2048 tokens。
- **前端**：模型切换为 `?model=` 整页重载（先释放旧实例内存）；启动时按 manifest 应用对应默认采样参数（官方 demo 默认值）与示例；支持流式输出、停止生成、多轮上下文裁剪、Enter 发送 / Shift+Enter 换行、深浅色主题与移动端布局。
- **采样**：与官方 demo `_sample_next_token` 一致（屏蔽 `36800` 与 `>=36802`，最后 64 个生成 token 的重复惩罚，temperature / top-p，停止于 `0` 或 `36801`）。
- **浏览器要求**：支持 WebAssembly SIMD（Chrome 91+ / Firefox 89+ / Safari 16.4+）；需通过 HTTP 服务访问。

## 验证

```bash
# numpy 参考输出（可选，约 10 秒/模型）
python3 scripts/reference.py        # 英文: '3 - 5 = -2.'
python3 scripts/reference.py --zh   # 中文: '等于49。'

# 浏览器端到端（需先启动 http.server，并安装 Playwright）
```

浏览器端已验证：两模型加载（本地约 1.1 s）、英文问答（"What is 3 - 5?" → `3 - 5 = -2.`）、中文算术（"带了68元出门，买东西花掉19元，还剩多少钱？" → `等于49。`）、贪心模式与参考输出一致、停止按钮、中文/英文切换、移动端无横向溢出、无控制台错误。

浏览器端分词器另与 HuggingFace `tokenizers` 对比 12 组样例（英文、缩写、数字、Emoji、中文、特殊 token、空白）全部一致。

## 已知限制

- 量化只在当前两个 checkpoint 上校验过；更换 checkpoint 需确认 `config.json` 与引擎布局一致（`scripts/convert.py` 会校验并报错）。
- 单线程推理，未使用 WASM threads / SharedArrayBuffer，因此无需 COOP/COEP 响应头，但吞吐低于多线程版本。
- 模型本身为 146M 小模型，英文/中文各自只面向简短日常对话与简单四则运算，不擅长代码、长文写作或严格格式提取。
- 每次切换模型或刷新页面都会重新下载约 151 MB 权重（依赖浏览器 HTTP 缓存，未使用 IndexedDB 持久化）。
