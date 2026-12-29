# Haidass Chat 2.0 浏览器本地版

在浏览器里直接运行 146M 对话模型，无需 GPU 或推理服务器：

- 英文：`DALabCommunity/Haidass-Chat-2.0-146M`
- 中文：`DALabCommunity/Haidass-Chat-2.0-146M-zh`

模型为自定义 Haidass 解码器（31 层、宽度 512、8 头，QK-Norm、部分 RoPE、3 抽头 Canon 卷积、Layer-0 value residual、每头 sigmoid 门控、SwiGLU、第 2 层 bigram/trigram 查表记忆、tied lm_head）。权重按行 int8 量化（约 151 MB / 模型），分词、推理、采样全部在本地浏览器完成。

## 特性

- **WebGPU 加速 + 自动回退**：优先使用 WebGPU 计算管线（WGSL 算子移植，权重 int8 packed、KV cache bf16）；WebGPU 不可用或初始化失败时自动回退到 Rust→WebAssembly SIMD 引擎，并在界面标注当前后端。
- **单模型按语言呈现**：默认按浏览器语言选择模型（`zh*` → 中文模型，否则英文模型），可用 `?model=en|zh` 覆盖；界面只展示、确认、下载、缓存当前语言对应的模型与文案。
- **确认后下载 + 浏览器缓存**：首次使用未确认时零模型请求；确认后流式下载并显示进度；权重通过 Cache Storage（`haidass-model-v1`，键含 `weightsId`）缓存，刷新/再次访问直接命中缓存不再下载，版本变化自动替换旧缓存。
- **对话模式**：回复生成期间仍可继续输入并发送，直接打断当前回复并切换到新消息（保留已生成的部分），不提供单独的停止按钮；Enter 发送、Shift+Enter 换行，兼容输入法组合态。
- **对话记录持久化**：按模型保存在 `localStorage`（`hd-messages-<key>`，保留最近 100 条），刷新后恢复；新对话需确认后清空（同时清空向量记忆）。
- **上下文压缩 + LangChain 向量记忆**：按 `maxNew` 预留生成窗口；超出上下文的旧轮次用 `Intl.Segmenter` 切句，通过 LangChain.js `MemoryVectorStore` 以 512 维向量存入本地向量库（模型自带 token embedding 表的均值池化，纯本地、无额外模型下载、不做文本摘要）；每轮按当前问题余弦相似度检索 top-k 相关片段注入提示，预算封顶且不影响最新消息；最新消息超长时仅安全截断内容（保留头尾与角色模板）。记忆存 `hd-memory-<key>`，可在设置中查看/清空。
- **流式语音全双工**：使用浏览器原生 Web Speech API（无需额外语音模型）。语音识别连续流式（interim 实时写入输入框，final 自动发送）；回复生成时 TTS 按句切分流式朗读；用户说话（interim/final）、打字发送或新消息都会立即打断当前生成与朗读（barge-in）；自动朗读可开关并持久化，不支持 API 时优雅禁用。只有浏览器真正触发 `onstart` 才显示“正在聆听”，启动超时（8 秒）自动退出并提示，连续静音 3 次后自动关闭麦克风，再次点击麦克风可随时停止。语音端点自动检测：interim 后静音约 900ms（或浏览器提前 `onend`）自动提交并发送，随后重启识别继续全双工；打字（无需发送）或开口说话都会立即打断当前生成与 TTS 朗读并保留已生成部分。
- **可安装 PWA / 离线壳**：带 `manifest.webmanifest`、192/512 图标（含 maskable）与 Service Worker；可添加到桌面/主屏以独立窗口运行，应用壳与静态资源预缓存供离线启动；模型权重继续由应用自己的 Cache Storage 管理（Service Worker 不重复缓存 140+ MB 模型），已加载过的模型在离线时仍可对话。
- **设置**：Temperature、Top-P、最大生成长度、重复惩罚按模型单独保存，附恢复默认、当前模型向量记忆计数/清空与清除当前模型缓存（均二次确认）。
- **界面**：React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui（Radix）+ lucide-react，全局状态由 Zustand 管理；深浅色跟随系统，移动端自适应、触控目标 ≥ 44px、键盘可达。
- **移动端优化**：Header/Composer 适配刘海与 Home 指示条安全区（`env(safe-area-inset-*)`），移动端紧凑间距与更短占位/提示文案，输入框 16px 避免 iOS 自动缩放，表单控件与确认按钮 ≥44px，设置面板使用可滚动内容 + 吸底操作栏并放大关闭按钮，聊天区与弹窗 `overscroll-contain`，viewport 加 `interactive-widget=resizes-content` 配合移动键盘收缩布局。

## 本地运行

需要 Node 22+、Python 3 + numpy；构建 WASM 引擎需要 Rust 与 `wasm32-unknown-unknown` target。

```bash
# 1. 构建前端（输出到 web/，会清空 web/）
cd frontend
npm ci
npm run build
cd ..

# 2. 准备 WASM 引擎（仓库已包含构建产物 frontend/public/haidass_engine.wasm，可跳过）
cd engine
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/haidass_engine.wasm ../frontend/public/haidass_engine.wasm
cd ..

# 3. 下载并转换模型（全自动；默认从 hf-mirror.com 下载两个模型到 web/model 与 web/model-zh）
python3 scripts/convert.py
#    可选：python3 scripts/convert.py --model en
#    或指定源：HF_ENDPOINT=https://huggingface.co python3 scripts/convert.py

# 4. 启动静态服务器（WebGPU 需要 secure context，localhost/127.0.0.1 可用）
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```

打开 `http://127.0.0.1:8080`。步骤 1 必须在步骤 3 之前，因为 Vite 构建会清空 `web/`。

开发模式：

```bash
python3 scripts/convert.py --out frontend/public   # 生成 frontend/public/model*
cd frontend && npm run dev
```

依赖与配置可参考 `frontend/package.json`。`web/`、`web/model*`、`.model-cache/`、`frontend/public/model*` 已加入 `.gitignore`，不提交大文件。

## 部署到 GitHub Pages

`.github/workflows/pages.yml` 在 push 到 `main` 或手动触发时运行：

1. 安装 Python/numpy、Rust wasm 目标、Node 22；
2. 构建 Rust WASM 引擎并复制到 `frontend/public/haidass_engine.wasm`；
3. `npm ci && npm run build` 构建 React 前端到 `web/`；
4. 恢复模型缓存（`.model-cache`、`web/model`、`web/model-zh`，key 基于 `scripts/**` 与引擎哈希）；未命中时从 `huggingface.co` 下载并转换；
5. 上传 `web/` 制品并通过 `actions/deploy-pages` 发布，确保 `web/.nojekyll` 存在。

站点地址：`https://adam-ikari.github.io/haidass-chat-web/`，支持 `?model=en` / `?model=zh`。模型产物不入库，绕过 GitHub 单文件 100 MB 限制；站点总量约 305 MB。

## 目录结构

```
engine/                  Rust 推理引擎 crate（wasm32 SIMD128）
  src/lib.rs             Haidass 完整前向推理
frontend/                React + Vite + Tailwind + shadcn/ui 前端
  public/haidass_engine.wasm   WASM 构建产物（约 48 KB）
  public/manifest.webmanifest  PWA manifest（图标在 public/icons/）
  src/service-worker.template.js  Service Worker 模板（构建时注入预缓存清单）
  src/lib/engine/        webgpu.ts（WGSL 后端）、wasm.ts、weights.ts
  src/lib/               config、tokenizer、i18n、cache、loader、inference、context、embedder、embeddings、memory、speech
  src/store/             Zustand 全局 store（会话、设置、加载/错误、持久化）
  src/components/        shadcn/ui 基础组件与 Header/Gate/Chat/Composer/Settings 等
scripts/
  haidass_common.py      架构常量、双模型注册表、safetensors 读取、int8 量化
  convert.py             下载并转换为 weights.bin / manifest.json / tokenizer.json
  reference.py           numpy 参考实现
web/                     构建输出（前端产物 + model*），不提交
brain/                   项目决策记忆（`brain` CLI 维护）
```

## 实现要点

- **权重格式**：所有矩阵（embed、qkv、o、w_gate、gate_up、down、ngram.table、ngram.proj）按行对称 int8 量化，每行一个 f32 scale；norm、canon、value_mix 保持 f32；ngram 索引保持 i64/i32；头部 64 字节自描述并双向校验。KV cache 为 bf16，残差流与计算为 f32。
- **WebGPU**：WGSL compute kernels 复刻同一套算子（embed/rmsnorm/int8 matmul/canon/qkrope/kvstore/attention/swiglu/add/ngram）；权重拆分为两个 storage buffer 以适配设备绑定上限；KV cache 每层独立 buffer；prefill 中间 token 不回读 logits。WebGPU 设备/管线创建或编译失败时销毁设备并回退 WASM。
- **WASM**：单线程 SIMD128，内存布局固定；权重流式直接写入 WASM 堆，避免额外 151 MB JS 峰值。
- **采样**：与官方 demo 一致——屏蔽 `36800` 与 `>=36802`，最后 64 个生成 token 重复惩罚，temperature/top-p，终止于 `0`（EOS）或 `36801`（`<|im_end|>`）。
- **上下文与向量记忆**：2048 tokens；按 `maxNew` 预留生成窗口（最少 64），不使用固定 64 token 截断；保留最新轮次，淘汰旧轮次切块后以本地模型 token embedding 均值池化得到 512 维向量，写入 LangChain.js `MemoryVectorStore`（`@langchain/core` + `@langchain/classic` + zod 校验持久化）。检索预算为 prompt 预算的 20%（上限 320 tokens），相似度阈值过滤；最新单条消息过长时保留头尾内容并保留 `<|im_start|>` 模板。
- **语音**：`webkitSpeechRecognition`/`SpeechRecognition` 连续识别 + 自动重启；`speechSynthesis` 在生成过程中按句入队朗读；打断通过 cancel generation + `speechSynthesis.cancel()` 实现；自动朗读偏好存 `hd-autospeak-<key>`。识别状态区分 `starting`/`listening`：初始启动延迟到 controller 绑定后，8 秒未收到 `onstart` 判为启动超时并提示，连续 3 次 `no-speech` 自动退出，停止按钮使用 `abort()` 且不会触发自动重启。端点检测：维护 `pendingInterim`，900ms 无新结果自动提交为 final 并 `abort()` 当前识别会话后重启，避免浏览器迟迟不给 final 或重复 final；浏览器自然 `onend` 时也会提交未完成的 interim。Composer 输入变更即调用 `bargeIn()`：打字即取消 TTS 并打断生成，保留输入内容与已生成的非空部分回复；点击麦克风启动也会先打断正在播放的 TTS。
- **PWA**：`vite.config.ts` 内联小型构建插件 `pwaServiceWorker()` 读取 `src/service-worker.template.js`，将带 hash 的 bundle 资源与图标/引擎/manifest 写入 `web/sw.js` 并生成版本号；SW 导航请求网络优先并回退缓存 `index.html`，静态同源资源缓存优先，`/model*` 请求不拦截（交给应用的 `haidass-model-v1` Cache Storage）；旧 `haidass-shell-*` 版本自动清理。生产构建注册 `sw.js`（`updateViaCache: 'none'`），开发模式不注册；无新增依赖。
- **缓存与存储键**：Cache Storage `haidass-model-v1`；确认 `hd-confirm-<key>`；设置 `hd-settings-<key>`；对话 `hd-messages-<key>`；向量记忆 `hd-memory-<key>`（`key` 为 `en` 或 `zh`）。
- **模型选择**：无跨模型切换控件；`?model=` 覆盖浏览器语言默认值。清除缓存同时移除确认标记，下次需重新确认下载；另一模型缓存不受影响。
- **错误恢复**：加载失败显示可展开详情、重试与清除缓存并重试；生成失败回滚本轮用户消息并把输入内容还回输入框。

## 验证

- `cd frontend && npm run build`（`tsc -b && vite build`）通过。
- 浏览器端（Chromium + Playwright）已验证：
  - 中文/英文界面与模型隔离；未确认前无任何模型请求；确认后仅请求当前模型资源并缓存；刷新命中缓存无 `weights.bin` 网络请求。
  - WebGPU 可用时后端为 WebGPU 并输出正确结果（中文 `1+1` → `等于2。`，与 WASM 贪心输出一致）；不可用时自动回退 WebAssembly SIMD 并正确生成（中文 `带了68元…` → `等于49。`）。
  - 对话持久化刷新恢复、生成中输入并发送直接打断、新对话/清除缓存二次确认、设置持久化、移动端 390px 无横向溢出。
  - 向量记忆：长对话触发旧轮次切块写入 `hd-memory-<key>`（512 维向量），问题检索命中事实并注入回复；新对话/清空记忆确认后仅清当前模型，另一模型不受影响；超长最新消息保留头尾并正常回答。
  - 语音：stub SpeechRecognition 验证 continuous/interim 流式输入与 final 自动发送；stub speechSynthesis 验证生成期间即开始按句朗读；语音/文字打断（barge-in）取消生成与朗读并继续新输入；不支持 API 时按钮禁用或隐藏且无报错。状态机验证：不触发 `onstart` 时先显示“正在启动语音识别”，8 秒超时后自动复位并提示；连续 no-speech 自动停止；点击停止后 `onend` 不重启；仅 interim 时 900ms 静音自动发送且只发送一次，`onend` 携带 interim 也只发送一次，自然 final 不重复；打字立即打断生成/TTS、保留部分回复与输入并可继续发送。
  - PWA：Chromium `Page.getInstallabilityErrors` 为空；SW 预缓存 app shell 与静态资源；离线刷新后应用壳与已缓存模型可用并完成回答；`/model*` 不进入 shell 缓存。
  - 移动端（320/390/430px）：无横向溢出；Header/Composer/设置/确认弹窗按钮均 ≥44×44px；移动输入框字号 ≥16px、短 placeholder；英文/中文布局与设置吸底栏正常。
