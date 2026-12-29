# Small Talk（闲聊）

在浏览器里聊天：中文/英文各用一套本地对话模型，加上本地 BGE 记忆检索模型；不用注册，聊天记录、记忆和设置保存在浏览器里。

- 英文对话模型：`DALabCommunity/Haidass-Chat-2.0-146M`
- 中文对话模型：`DALabCommunity/Haidass-Chat-2.0-146M-zh`
- 记忆检索模型：`Xenova/bge-small-zh-v1.5`（512 维）/ `Xenova/bge-small-en-v1.5`（384 维）

界面中文名为 **闲聊**，英文名为 **Small Talk**。隐私政策见 [PRIVACY.md](PRIVACY.md)，使用声明见 [TERMS.md](TERMS.md)，许可证说明见 [LICENSES.md](LICENSES.md)，应用代码采用 [MIT License](LICENSE)。

## 功能

- **本地对话**：主模型约 151 MB（按行 int8 量化；31 层、宽度 512、8 头、QK-Norm、部分 RoPE、3 抽头 Canon 卷积、Layer-0 value residual、每头 sigmoid 门控、SwiGLU、第 2 层 bigram/trigram 查表记忆、tied lm_head）。WebGPU 可用时走 WGSL 管线，否则自动回退 Rust→WebAssembly SIMD。界面不显示后端/参数等技术信息。
- **用户点击后下载与缓存**：未缓存时打开先停在确认页，点击“下载并开始聊天”后才发起模型请求并流式下载、显示 MB 进度；说明中写明约多少 MB、会使用网络流量、移动网络下可能产生费用。不设勾选框，也不因旧确认记录或缓存被清空而自动开始下载。已有完整缓存时打开直接进入对话，无需再点确认；若缓存被清空则重新回到确认页。中文约 175 MB（151 + 24），英文约 185 MB（151 + 34）。下载内容缓存在 Cache Storage `haidass-model-v1`，离线可对话；清除缓存后需重新点击下载，聊天记录、记忆和设置保留。
- **语言模型隔离**：默认按浏览器语言选择（`zh*` → 中文，否则英文），可用 `?model=en|zh` 覆盖；只下载/使用当前语言模型。
- **对话**：模型按 token 流式生成，界面逐字渲染（先显示“正在思考…”，随后流式输出正文）；生成期间可以正常打字而不打断回复，按 Enter 发送才会打断当前回复并排队新消息（保留已生成部分）；Enter 发送、Shift+Enter 换行；按模型保存最近 100 条消息到 `hd-messages-<key>`；新对话需二次确认并同时清空记忆与对话状态。语言只决定界面文案与模型回复语言倾向，输入任何语言都可以。
- **首次使用引导**：模型就绪后首次弹出引导，可以给 AI 起名字（预设名字点选，或点“随机”随机选一个，也能自己写），默认打开主动对话（中频率）和浏览器通知，可逐项关闭或改频率；点击“保存并开始聊天”后保存名字、偏好并在该点击中请求通知权限；“暂不开启”保持关闭；两种选择都记 `hd-onboard-<key>`，之后不再弹出，设置里随时可改。
- **真实对话模拟层**：`conversation.ts` 对用户输入做意图分类（问候、提问、负面情绪、分享顺利小事、纠正、身份试探、道别、请求、近况），维护 `hd-convo-<key>` 对话状态（话题、意图、轮次、用户/助手最近一句、最多 5 条待说想法）。所有回合都由本地模型生成，不使用固定回复映射、关键词 emoji 映射或预设对话模板；提示词采用模型原生 `system` + `user`/`assistant` 轮次，身份与记忆合并进一条系统指令，不再插入伪造的“好的”确认轮或发言指引轮；本地模型先私下生成一段真实内心反应（`innerThought` / `innerThoughts` 保存于 `hd-convo-<key>`，默认不显示、不写入聊天记录、不注入后续提示词/上下文/通知），再用干净的 system 风格指令流式生成可见回复；设置里的调试开关 `debugShowInner`（默认关闭）打开后，内心活动会在对话时间线中以独立虚线注记实时显示（`hd-inner-<key>` 保存消息 id 到内心活动的映射），关闭后隐藏；清洗过滤任何提及内心想法/心里的想法/刚才想法/思考过程/提示词/上下文的句子。模型输出经 `dialogue.ts` 清洗，去掉提示词回声与 AI 自我暴露，去掉模板标签、角色前缀、提示词/规则回声、内部推理、括号舞台说明，以及“作为AI/语言模型/助手”等自我暴露；模型输出里若不自然出现 AI 身份表述则按身份自然带过；主动消息只在清洗后写入可见记录，不把原始生成流或内心草稿显示到界面。
- **对话记忆**：上下文上限 2048，按 `maxNew` 预留生成窗口。超出的旧轮次切句并合并为约 220 字符的块，用本地 BGE 模型编码（文档不加前缀，query 使用 BGE 检索前缀；CLS pooling + L2 normalize），写入 LangChain.js `MemoryVectorStore`。检索预算为 prompt 预算的 20%（上限 280 tokens），相似度阈值 0.45，最多取 5 条；记忆作为独立历史 user/assistant 轮次注入，不改写当前用户消息，不做文本摘要。存 `hd-memory-<key>`（schema v2，含 embedder 标识）。
- **身份设定**：设置里可填“它的身份”（名字/性格/角色，最多 120 字符）和“怎么称呼你”（最多 40 字符）。作为隐藏的身份指令轮次进入上下文，不写入聊天记录；存 `hd-identity-<lang>` / `hd-user-<lang>`。
- **后台主动对话与预判**：设置里有开关与频率：高 30 秒 / 中 2 分钟 / 低 10 分钟；关闭后清除定时器。页面保持打开（含后台标签页）时，静默达到所选时间后由本地模型主动想一个之前没说过的新方向并发消息提问；用户未回复时每到一个周期继续积累新的想法和主动消息，用户发消息后这些内容都在上下文中并重置计时。隐藏提示不保存在聊天记录，不再用预设追问模板补问号；与最近 8 条内容去掉标点/emoji 后相同的想法会跳过，不重复写入。存 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`。
- **浏览器通知**：需用户授权；页面在后台时对新回复或主动消息显示系统通知。仅页面打开时可用，关闭页面后不会推送或主动发起（纯静态站无服务端推送）。存 `hd-notify-<key>`。
  - 主动计时与频率：高 30 秒 / 中 2 分钟 / 低 10 分钟；开启后无用户输入会持续积累新想法并重置间隔，发送消息重置计时。
- **本地模型 token 预算**：不按云端成本压缩回复；默认 `maxNew` 为 512（上限 1024），上下文上限 2048，记忆检索预算提升到 prompt 预算的 25%（上限 480 tokens），让本地模型有足够空间生成完整、自然的多句回复。
- **纯 emoji 回复**：不使用关键词到 emoji 的映射，也不自动追加表情或表情包；纯 emoji 输出允许，清洗不会丢弃 emoji，ChatArea 以 44–48px 显示独立 emoji 消息，助手 emoji 消息保留在模型上下文中。
- **流式语音**：浏览器 Web Speech API 连续识别（interim 写入输入框、final 自动发送、900ms 静音自动提交）与 speechSynthesis 按句朗读；说话/发送/新消息会打断生成与朗读；支持启动超时、连续静音自动关闭、点击停止；自动朗读存 `hd-autospeak-<key>`。
- **可安装 PWA 与离线**：Service Worker 预缓存应用壳、图标与本地 `ort/` 资产（ONNX Runtime Web）；`/model*` 请求不进入 SW 缓存，由应用自己的 Cache Storage 管理；manifest、tokenizer 也缓存并支持离线回退；已加载模型离线可用。
- **设置与界面**：设置包含身份、后台主动对话、浏览器通知、对话记忆、下载与缓存、隐私/使用声明/许可；不显示温度、Top-P、生成长度、重复惩罚、后端等技术项（默认温度中文 0.3 / 英文 0.4）。聊天/记忆/设置使用“保存”，下载内容使用“缓存”。支持中英文文案、深浅色、移动端安全区、触控目标 ≥ 44px、可滚动弹窗与吸底操作栏。
- **隐私与合规文案**：应用内弹窗与仓库文档包含隐私政策（GDPR/UK GDPR/瑞士 FADP/加州 CCPA-CPRA/巴西 LGPD/中国 PIPL 权利说明）、使用声明与许可证说明；模型/组件许可见 [LICENSES.md](LICENSES.md)。

## 本地运行

需要 Node 22+、Python 3 + numpy；构建 WASM 引擎需要 Rust 与 `wasm32-unknown-unknown` target。

```bash
# 1. 构建前端（输出到 web/，会清空 web/）
cd frontend
npm ci            # 可使用 --ignore-scripts；.npmrc 已跳过 onnxruntime-node 下载
npm run build
cd ..

# 2. 准备 WASM 引擎（仓库已包含构建产物 frontend/public/haidass_engine.wasm，可跳过）
cd engine
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/haidass_engine.wasm ../frontend/public/haidass_engine.wasm
cd ..

# 3. 下载并转换对话模型（默认从 hf-mirror.com 下载到 web/model 与 web/model-zh）
python3 scripts/convert.py
# 4. 下载并准备本地 BGE 记忆模型（约 24 MB / 34 MB）
python3 scripts/convert_embed.py
#    可选：python3 scripts/convert.py --model en
#    或指定源：HF_ENDPOINT=https://huggingface.co python3 scripts/convert_embed.py

# 5. 启动静态服务器（打开 http://127.0.0.1:8080）
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```

步骤 1 必须在步骤 3 之前，因为 Vite 构建会清空 `web/`。本地迭代可 `npx vite build --emptyOutDir false` 保留 `web/model*`。

开发模式：

```bash
python3 scripts/convert.py --out frontend/public
python3 scripts/convert_embed.py --out frontend/public
cd frontend && npm run dev
```

`onnxruntime-node` 的 postinstall 在本环境会失败；`frontend/.npmrc` 设置 `onnxruntime_node_install=skip`，可加 `--ignore-scripts` 或 `ONNXRUNTIME_NODE_INSTALL=skip`。`web/`、`web/model*`、`web/model-embed-*`、`.model-cache/`、`frontend/public/model*` 已加入 `.gitignore`。

## 部署到 GitHub Pages

`.github/workflows/pages.yml` 在 push 到 `main` 或手动触发时运行：

1. 安装 Python/numpy、Rust wasm 目标、Node 22；
2. 构建 Rust WASM 引擎并复制到 `frontend/public/haidass_engine.wasm`；
3. `npm ci && npm run build` 构建 React 前端到 `web/`（设置 `ONNXRUNTIME_NODE_INSTALL=skip`）；
4. 恢复模型缓存（`.model-cache`、`web/model`、`web/model-zh`、`web/model-embed-zh`、`web/model-embed-en`，key 基于 `scripts/**` 与引擎哈希）；未命中时从 `huggingface.co` 下载并转换主模型与 BGE 模型；
5. 上传 `web/` 制品并通过 `actions/deploy-pages` 发布，确保 `web/.nojekyll` 存在。

站点地址：`https://adam-ikari.github.io/haidass-chat-web/`，支持 `?model=en` / `?model=zh`。站点总量约 395 MB（两套主模型、两套 BGE 模型与 ONNX Runtime Web 资产）。

## 目录结构

```
engine/                  Rust 推理引擎 crate（wasm32 SIMD128）
  src/lib.rs             Haidass 前向推理
frontend/                React + Vite + Tailwind + shadcn/ui 前端
  public/haidass_engine.wasm   WASM 构建产物
  public/manifest.webmanifest  PWA manifest（图标在 public/icons/）
  src/service-worker.template.js  Service Worker 模板
  src/lib/engine/        webgpu.ts、wasm.ts、weights.ts
  src/lib/               config、tokenizer、i18n、legal、identity、expression、proactive、cache、loader、embed-model、inference、context、embedder、embeddings、memory、speech
  src/store/             Zustand 全局 store
  src/components/        Header/ModelGate/ChatArea/Composer/SettingsDialog/InfoDialog/ConfirmDialogs 等
scripts/
  haidass_common.py      架构常量、双模型注册表、safetensors 读取、int8 量化
  convert.py             下载并转换对话模型为 weights.bin / manifest.json / tokenizer.json
  convert_embed.py       下载 BGE 模型到 web/model-embed-zh 与 web/model-embed-en
  reference.py           numpy 参考实现
web/                     构建输出（前端产物 + model*），不提交
brain/                   项目决策记忆（`brain` CLI 维护）
PRIVACY.md / TERMS.md / LICENSES.md / LICENSE
```

## 实现要点

- **权重格式**：矩阵按行对称 int8 量化，每行一个 f32 scale；norm、canon、value_mix 保持 f32；ngram 索引保持 i64/i32；头部 64 字节自描述并双向校验；KV cache 为 bf16，残差流与计算为 f32。
- **WebGPU / WASM**：WGSL kernels 复刻全部算子；WebGPU 初始化失败自动回退 WASM；WASM 单线程 SIMD128。
- **采样**：屏蔽 `36800` 与 `>=36802`，最后 64 token 重复惩罚，temperature/top-p，终止于 `0`（EOS）或 `36801`（`<|im_end|>`）；默认温度中文 0.3 / 英文 0.4。
- **BGE 记忆**：使用 `@huggingface/transformers` + `onnxruntime-web`，模型与 ORT wasm 全部本地加载（`web/ort/`，无 jsdelivr 请求）；`allowRemoteModels=false`，缓存走自定义 Cache Storage；BGE 加载失败回退主模型 token embedding。
- **离线元数据**：manifest/tokenizer 也先走网络写入 Cache Storage，失败时读缓存，离线刷新可用。
- **上下文注入顺序**：一条 `system` 隐藏消息（角色风格 + 身份 + 检索到的记忆）→ 保留的历史消息 → 当前消息；预算计算计入系统消息；不再插入伪造确认轮或指引轮，不过滤助手纯 emoji 消息。
- **对话模拟 / 主动 / 通知**：`conversation.ts` 记录话题、意图、`innerThought`/`innerThoughts` 与 `pendingThoughts`；每轮先生成并保存私密内心想法，再用 `buildReplySystem()` 的干净系统风格指令生成可见回复（内心想法不注入回复提示词、不展示、不外泄；`dialogue.ts` 的 `INNER_LEAK_RE` 过滤相关泄漏句）；所有回复均由模型生成，无本地固定回复、无 emoji 映射、无伪造指引轮；`sanitizeAssistantReply()` 过滤提示词回声、AI 自我暴露和内心想法/上下文泄漏，空结果不显示。主动生成时 `buildProactiveSystem()` 作为系统指令、`proactiveCue()` 作为最后隐藏提示，不写入聊天记录；只对清洗后的 `sanitizeProactiveReply()` 结果做去重（最近 8 条）与显示，生成过程不把原始流写入 `streaming`；不再用预设追问模板兜底；`isDuplicateThought()` 相同内容跳过保存并继续计时。无用户输入时按周期继续积累待说想法（`pendingThoughts` 最多 5 条），通知仅在 `document.hidden` 且已授权时由 `new Notification` 或 Service Worker `showNotification` 发送。
- **PWA**：`vite.config.ts` 构建插件把带 hash 的资源、图标、manifest、`ort/` 写入 `web/sw.js`；导航网络优先回退缓存 `index.html`，同源静态缓存优先，`/model[^/]*/` 交给应用缓存。
- **存储键**：Cache `haidass-model-v1`；`hd-settings-<key>`、`hd-messages-<key>`、`hd-memory-<key>`、`hd-convo-<key>`、`hd-inner-<key>`（调试时间线映射）、`hd-onboard-<key>`、`hd-notify-<key>`、`hd-autospeak-<key>`；`hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`。旧 `hd-confirm-<key>` 不再读取，也不触发下载。

## 验证

- `cd frontend && npx tsc -b`、`npm run lint`（仅既有 shadcn fast-refresh 警告）、`npx vite build --emptyOutDir false` 通过。
- agent-browser 无头 Chromium 已验证：
  - 品牌与文案：中文标题/页头“闲聊”、英文“Small Talk”；设置内无温度/Top-P/最大长度/重复惩罚/后端字样；下载确认、缓存、加载进度显示 MB；聊天/记忆用“保存”、下载内容用“缓存”。
  - 下载同意：未缓存时确认页无勾选框，按钮“下载并开始聊天（约 175 MB）”，正文写明会使用网络流量、移动网络可能产生费用；点击前 0 个模型请求；模拟写入旧 `hd-confirm-zh=1` 并清空 Cache Storage 后刷新仍停在确认页、无自动下载；下载完成后刷新直接进入对话（不出现确认页、0 个权重/embed 下载）。
  - 隐私/声明/许可：确认页与设置均可打开隐私政策、使用声明、许可证说明；内容含 GDPR、CCPA/CPRA、LGPD、PIPL 及模型/组件许可；设置内打开隐私后按 Escape 返回设置。
  - 身份：设置“它的身份/怎么称呼你”后，回复使用设定身份和称呼（如“小满/小明”）；持久化到 `hd-identity-zh` / `hd-user-zh`。
  - 真实对话模拟（无映射/无预设模板）：采用模型原生 system 提示与两阶段生成；实测“今天骑车一路绿灯…”先生成私密 `innerThought`，界面先显示“正在思考…”，随后流式渲染多句回复；流式过程中 DOM 文本长度从“那”逐步增长到 48 字，最终保存完整回复且 `innerThoughts` 计数为 1。
  - 首次使用引导：弹窗含名字输入（第一个预设“小满”）、6 个预设名字按钮和“随机”按钮；点随机后名字变为“阿澄”，保存后 `hd-identity-zh=阿澄`、`hd-onboard-zh=1`；主动对话开关/频率/通知默认与保存逻辑同上；输入框 placeholder 为“说点什么…”。
  - 全双工输入：生成回复期间在输入框打字不会打断当前回复；实测回复生成中填入“先写着下一条”，回复完整保存（沙发回复为多句自然文本）且输入框保留“先写着下一条”，随后发送才打断/排队。
  - 调试开关：默认关闭时时间线 `[data-inner-activity]` 节点为 0；设置里打开“在时间线显示内心活动”后，旧回复与新生成都会显示虚线条内心活动；流式生成时内心活动节点也逐步增长（“绿”→“绿灯亮了…”），回复开始后在其下方流式输出；实测 `innerMap` 持久化 2 条、重载后仍显示，助手回复不含“内心/想法/思考/提示词/上下文”。
  - 纯 emoji：模型输出纯 emoji 时不被清洗丢弃；不使用关键词映射。
  - 后台主动对话与预判：默认开关关闭、频率中；选中高（30 秒）后等待约 36 秒生成预判式主动消息，含问号与 😊，隐藏提示不写入 `hd-messages-zh`；用户不回复时按周期继续积累新想法，重复内容被 `isDuplicateThought` 跳过（再等 36 秒消息数保持不变）；设置持久化 `hd-proactive-zh=1`、`hd-proactive-freq-zh=high`；关闭开关后 `hd-proactive-zh=0`，再等待 34 秒不再新增消息。
  - 通知：stub `Notification` 且页面后台时，开启通知后主动消息触发系统通知（title “闲聊”，body 为消息内容）；通知偏好 `hd-notify-zh=1`。
  - 其他既有验证：中文/英文对话与默认温度、长对话 BGE 记忆检索与新对话/清空记忆确认、语音 stub（连续识别/自动提交/打断/超时/静音停止）、PWA 离线与安装性（installability 无错误）、移动端 320/390/430px 无横向溢出、触控目标 ≥44px。
