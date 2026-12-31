# Small Talk（闲聊）

在浏览器里聊天：中文/英文各用一套本地对话模型，加上本地 BGE 记忆检索模型；不用注册，聊天记录、记忆和设置保存在浏览器里。

本项目是**通用全双工异步实时长思维链 agent 运行时的外壳**：`agent-runtime/` 是 Rust 运行时本体，当前这个“闲聊”浏览器应用是外壳的实验宿主；后续路线图以 agent 运行时为主，见 [docs/agent-runtime-roadmap.md](docs/agent-runtime-roadmap.md)。

- 英文对话模型：`DALabCommunity/Haidass-Chat-2.0-146M`
- 中文对话模型：`DALabCommunity/Haidass-Chat-2.0-146M-zh`
- 记忆与路由模型：`Xenova/bge-base-zh-v1.5`（768 维）/ `Xenova/bge-base-en-v1.5`（768 维）
- 可选的按需模型（首次使用前确认，不会自动下载；推理全部本地）：
  - 小型计算模型：`HuggingFaceTB/SmolLM2-135M-Instruct`（int8 ONNX，约 139 MB，权重 137 MB，小于主模型 151 MB），按 few-shot 生成短 Lua 代码，在本地 Lua 5.4 WASM 沙箱（wasmoon，约 423 KB）中运行一次；生成代码失败或结果不可用时回退本地求值器
  - 可选视觉模型：`HuggingFaceTB/SmolVLM-256M-Instruct`（q4f16 ONNX，约 194 MB），只输出图片观察或 OCR 文本
  - Jev 语义路由不新增下载：复用本地 BGE base，离线生成的原型向量约 556 KB

界面中文名为 **闲聊**，英文名为 **Small Talk**。隐私政策见 [PRIVACY.md](PRIVACY.md)，使用声明见 [TERMS.md](TERMS.md)，许可证说明见 [LICENSES.md](LICENSES.md)，应用代码采用 [MIT License](LICENSE)。

## 功能

- **本地对话**：主模型约 151 MB（按行 int8 量化；31 层、宽度 512、8 头、QK-Norm、部分 RoPE、3 抽头 Canon 卷积、Layer-0 value residual、每头 sigmoid 门控、SwiGLU、第 2 层 bigram/trigram 查表记忆、tied lm_head）。WebGPU 可用时走 WGSL 管线，否则自动回退 Rust→WebAssembly SIMD。界面不显示后端/参数等技术信息。
- **用户点击后下载与缓存**：未缓存时打开先停在确认页，点击“下载并开始聊天”后才发起模型请求并流式下载、显示 MB 进度；说明中写明约多少 MB、会使用网络流量、移动网络下可能产生费用。不设勾选框，也不因旧确认记录或缓存被清空而自动开始下载。已有完整缓存时打开直接进入对话，无需再点确认；若缓存被清空则重新回到确认页。中文约 254 MB（151 + 103），英文约 262 MB（151 + 111）。下载内容缓存在 Cache Storage `haidass-model-v1`，离线可对话；清除缓存后需重新点击下载，聊天记录、记忆和设置保留。
- **语言模型隔离**：默认按浏览器语言选择（`zh*` → 中文，否则英文），可用 `?model=en|zh` 覆盖；只下载/使用当前语言模型。
- **对话**：模型按 token 流式生成，界面逐字渲染（先显示“正在思考…”，随后流式输出正文）；生成期间可以正常打字而不打断回复，按 Enter 发送才会打断当前回复并排队新消息（保留已生成部分）；Enter 发送、Shift+Enter 换行；按模型保存最近 100 条消息到 `hd-messages-<key>`；新对话需二次确认并同时清空记忆与对话状态。语言只决定界面文案与模型回复语言倾向，输入任何语言都可以。
- **首次使用引导**：共 4 步。第 1 步由确认页一次点击开始首次下载（主模型、记忆/语义路由嵌入、当前语言基础知识库随同一流程准备；之后可选模型仍单独确认）。第 2 步聊天方式（名字、主动对话/频率、朗读）；第 3 步说明必需与可选本地模型的功能、大小、设备/内存/耗时差异，以及基础知识库可在设置里启停或删除；第 4 步通知与麦克风权限，只在点击“保存并开始聊天”时申请，拒绝或不支持仍可聊天，之后可在浏览器站点设置修改。模型大小从配置/规格派生，文案不暴露 WebGPU/CPU、模型名等内部名词。
- **真实对话模拟层**：`conversation.ts` 对用户输入做意图分类（问候、提问、负面情绪、分享顺利小事、纠正、身份试探、道别、请求、近况），维护 `hd-convo-<key>` 对话状态（话题、意图、轮次、用户/助手最近一句、最多 5 条待说想法）。所有回合都由本地模型生成，不使用固定回复映射、关键词 emoji 映射或预设对话模板；提示词采用模型原生 `system` + `user`/`assistant` 轮次，身份与记忆合并进一条系统指令，不再插入伪造的“好的”确认轮或发言指引轮；本地模型先私下生成一段真实内心反应（`innerThought` / `innerThoughts` 保存于 `hd-convo-<key>`，默认不显示、不写入聊天记录、不注入后续提示词/上下文/通知），再用干净的 system 风格指令流式生成可见回复；设置里的调试开关 `debugShowInner`（默认关闭）打开后，内心活动会在对话时间线中以独立虚线注记实时显示（`hd-inner-<key>` 保存消息 id 到内心活动的映射），关闭后隐藏；清洗过滤任何提及内心想法/心里的想法/刚才想法/思考过程/提示词/上下文的句子。模型输出经 `dialogue.ts` 清洗，去掉提示词回声与 AI 自我暴露，去掉模板标签、角色前缀、提示词/规则回声、内部推理、括号舞台说明，以及“作为AI/语言模型/助手”等自我暴露；模型输出里若不自然出现 AI 身份表述则按身份自然带过；主动消息只在清洗后写入可见记录，不把原始生成流或内心草稿显示到界面。
- **对话记忆**：上下文上限 2048，按 `maxNew` 预留生成窗口。超出的旧轮次切句并合并为约 220 字符的块，用本地 BGE 模型编码（文档不加前缀，query 使用 BGE 检索前缀；CLS pooling + L2 normalize），写入 LangChain.js `MemoryVectorStore`。检索预算为 prompt 预算的 20%（上限 280 tokens），相似度阈值 0.45，最多取 5 条；记忆作为独立历史 user/assistant 轮次注入，不改写当前用户消息，不做文本摘要。存 `hd-memory-<key>`（schema v2，含 embedder 标识）。
- **身份设定**：设置里可填“它的身份”（名字/性格/角色，最多 120 字符）和“怎么称呼你”（最多 40 字符）。作为隐藏的身份指令轮次进入上下文，不写入聊天记录；存 `hd-identity-<lang>` / `hd-user-<lang>`。
- **后台主动对话与预判**：设置里有开关与频率：高 30 秒 / 中 2 分钟 / 低 10 分钟；关闭后清除定时器。页面保持打开（含后台标签页）时，静默达到所选时间后由本地模型主动想一个之前没说过的新方向并发消息提问；用户未回复时每到一个周期继续积累新的想法和主动消息，用户发消息后这些内容都在上下文中并重置计时。隐藏提示不保存在聊天记录，不再用预设追问模板补问号；与最近 8 条内容去掉标点/emoji 后相同的想法会跳过，不重复写入。存 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`。
- **浏览器通知**：需用户授权；页面在后台时对新回复或主动消息显示系统通知。仅页面打开时可用，关闭页面后不会推送或主动发起（纯静态站无服务端推送）。存 `hd-notify-<key>`。
  - 主动计时与频率：高 30 秒 / 中 2 分钟 / 低 10 分钟；开启后无用户输入会持续积累新想法并重置间隔，发送消息重置计时。
- **本地计算**：`calculator.ts` 使用正式 lexer、递归下降数值 parser 和单变量多项式 linear/quadratic solver，不使用正则关键词/句式匹配，也不使用 `eval` / `Function`；支持算术、幂、阶乘、括号、隐式乘法、常见数学函数、常量、取模和一元一次/二次方程。Jev `calc` 路由且本地解析成功时直接以计算结果作为可见回复，不写入记忆、内心活动或聊天记录；解析器覆盖不了的自然语言问题回退主模型。`code_calc` 路由仍按需使用小型计算模型与 Lua 沙箱。
- **去 AI 味与连续对话**：`buildChatSystem` 不再使用第二人称角色设定，改为“像平时聊天一样，短句具体、只回应最后一条消息、记得刚聊过的内容、不说客服套话、不列清单/总结、不编造对方没说过的话”；`sanitizeAssistantReply` 去掉对正常回复的 AI 自述过滤（用户问“你是谁”时保留真实回答），保留泄漏/提示词回声过滤，并删除“刚才那版/上一版/草稿/没看到之前/你记混了/补一下刚才”以及“希望这对你有帮助、很高兴为您服务”等套话（只删句子，不生成或替换成固定回答；所有回复仍由模型生成）。Jev `answer` 原型加入这类指代错乱/归咎用户的失败样例，触发重写；首候选为空或被过滤空时也会重写；不再因为“我是 AI 助手”这类身份回答把整条回复删空。
- **类 Jev 语义路由**：`decision.ts` 复用本地 BGE 嵌入，对离线生成的多组原型句向量（`decision-vectors.ts`）做余弦打分，一次回答多个结构化问题：路由 `chat|calc|story|code_calc`、是否使用知识包、是否观察图片、复杂度 1–5，并给出各项概率/置信度与原始分差；低置信度时仲裁回退到聊天。生成前还输出动态编排 `orchestration`：`quick_only|quick_then_full|full_direct`（低置信度保守回退 `quick_then_full`；故事固定 `story_serial`，涉及计算/知识检索/图片观察时至少 `quick_then_full`）。`quick_only` 且快回答通过裁决时直接作为最终回答；`quick_then_full` 先展示通过裁决的快回答，再生成完整回答并替换；快回答由大模型先生成短候选（≤36 token），Jev 对（用户问题、候选）做 `accept|revise|leak` 裁决后才展示，未通过不展示。计算求值/小型代码模型沙箱、知识库检索、图片观察作为后台任务与快回答并行，进入完整回答前汇合结果；不再阻塞首屏。完整回答生成后同样经 Jev 裁决，不通过则用隐藏指令重写一次并二次裁决，两个候选都未通过时按接受概率减泄漏风险分择优。回答保存前再经 Jev `verify` 判断正确性（`correct|incorrect`；含数值事实与计算结果的数字一致性兜底）；判定错误时内部追加一轮“上一版回答 + 隐藏纠错提示”的对话继续生成修正，把修正作为后续助手消息追加到时间线，再次经回答裁决后保存；整个过程不在界面暴露技术细节或裁决过程。没有关键词、正则或字符匹配路由；没有网络请求或云端模型。`decision-vectors.ts` 按 BGE 模型分别保存 int8 量化原型向量；没有 BGE 时回退到 token embedding 运行时生成原型向量。
- **故事流程**：路由为 `story` 时由 Jev 给出 `story_serial` 编排。中文优先使用独立的故事小模型 TinyStoriesAdv_92M（本地 int8 ONNX，约 96 MB，按需确认下载并缓存，与慢速聊天模型分离；可在设置里删除）；先用基础模型生成以“从前”开头的短开头，再由故事模型在独立 Web Worker 中分段流式续写为多条助手消息（不阻塞界面与语音），每段可被说话或输入打断，最终正文逐条保存并写入故事记忆。未下载或英文场景回退基础引擎单段生成。标题、大纲/设定与提示词不进入可见回复。`INNER_LEAK_RE` 过滤泄漏句。
- **本地知识包**：`frontend/public/knowledge/manifest.json` 列出可安装包（`guide-zh` / `guide-en` 标记 `essential: true`，JSONL 每条含 `id/title/text/source/version` 字段，不含许可字段），当前语言必要包显示为“基础知识库”/“Basic knowledge base”，首次加载时自动安装，完成后写 `hd-essential-knowledge-<lang>` 标记；之后加载时若已安装版本与 manifest 版本不同会自动更新并保留原启用状态，用户删除后不会因标记而静默重装；任何 guide 内容或字节数变化都必须同步提升 manifest 与 JSONL 行的版本号。下载后正文与 BGE 向量存入 IndexedDB `haidass-knowledge-v1`，其他知识包可在设置里安装、启用/停用、更新、删除。可选 `poetry-zh`（“唐诗宋词”，245 条：176 首唐诗 + 69 首宋词，约 0.12 MB，整理自 chinese-poetry）提供原文与部分白话释义，不会随首次安装自动安装；只在路由判断为需要知识时检索 top-3（BGE 余弦阈值 0.42），带标题/来源/版本作为隐藏参考注入 system，不写记忆、内心活动或聊天记录。许可信息不在知识包内容或界面中展示，只在设置的“许可证说明”入口查看。字节数与字段校验失败不会写入；删除会移除包与条目。
- **慢速完整回复模型（可选，仅 WebGPU）**：`Qwen3.5-0.8B` ONNX q4f16（Apache-2.0，主模型约 604 MB，含 tokenizer、decoder 与 embed_tokens 两个外部数据文件）加独立 MTP 头（`danyalmalik/Qwen3.5-0.8B-MTP-ONNX-WebGPU`，Apache-2.0，约 95 MB）合计约 699 MB。运行时按需给 decoder 图追加 final-norm hidden 输出并加载 MTP 头，每次最多草拟 3 个 token，由主模型批量验证后按目标分布接受/残差重采样；MTP 初始化、加载或任意步骤失败自动回退 Transformers.js 普通解码，无 MTP 缓存或未启用时完全走普通解码。无 WebGPU 时设置与引导不显示该项、运行时拒绝加载且不回退 WASM；旧 Qwen3-0.6B/Qwen2.5-0.5B 缓存按 legacy 清理。
- **慢模型 KV 增量复用**：worker 在 `chat`/`stage` 各自会话中每 64 token 及每次请求完成时保存 32 个轻量 checkpoint（`seq_pos/seg_start/prev_token/prev2_token/hist` 等 recurrent 状态快照，不复制权重/不保存完整 KV），输入草稿在 600ms 防抖后做只读前缀预热；下一条消息或草稿前缀命中时从最长匹配 checkpoint 恢复，`started` 事件返回 `reusedTokens`，指标在 `window.__smallTalkMetrics().recent` 中可查。
- **全双工本地生成**：主模型由 `chat-worker` 独占一份权重；`engine/backend.ts` 用能力协商注册表按 WebGPU→WASM 顺序加载 `EngineModel`，worker 不再含后端硬分支。WebGPU 用 `WebGpuModel` 共享 `w0/w1` 权重与 compute pipelines，创建 `chat`/`stage` 两个 `WebGpuSession`（各自持有 KV、激活、scores、readback、位置）；WASM 由 Rust 会话表共享同一线性内存权重区，只为每个会话分配 KV/scratch/位置。`chat` 与 `stage` 是独立队列与独立会话，主线程通过增量 token（token id）和 `cancel` 消息驱动；非故事轮的私密内心活动在 `stage` lane 与 `chat` lane 的可见回复并行生成，故事大纲仍等待后再续写；WebGPU 且慢模型已缓存时，`quick_then_full` 轮在快答产生首个 token 后启动慢模型，确保快答优先获得模型资源；慢模型复用 `slow-worker` 串行队列，快答通过后继续显示快答，慢模型完成后以完整回答替换快答并只提交一条助手消息（慢模型不可用或未通过时走原有回退/更正流程）；`slow-worker` 独立持有慢模型权重与 KV，token 改为 delta 文本并返回 `cancelled` 与取消延迟。可见流式文本仅渲染稳定片段（句末或较长分句）并保持 append-only，未稳定草稿不显示；TTS 在语音流内部维护最多 3 条 utterance 的有界队列，按 `onend` 串行播放，超限丢弃最旧并在打断时清空。引擎 prefill 周期性让出事件循环以响应取消；取消会停在 tokens 之间并重置当前会话，不是只隐藏输出。`turn-state.ts` 维护显式阶段与 append-only 已显示文本，`turn-commit.ts` 以 turn id 幂等串行提交聊天记录/内心活动/记忆/通知；`input-session.ts` 记录输入/语音草稿修订；`stream-metrics.ts` 记录首 token 延迟、总耗时、取消确认延迟、排队等待、并发标记、堆内存和丢弃 token 数（`window.__smallTalkMetrics()`）。
- **按需小型计算模型与 Lua 沙箱**：只有语义路由为 `code_calc` 且模型已缓存时，才单轮运行 `SmolLM2-135M-Instruct`（int8，约 139 MB，限制最多 24 个新 token、20 秒超时，调用后立即释放 pipeline）。模型按 few-shot 写一小段 Lua 代码，经清洗后交给 wasmoon Lua 5.4 WASM 沙箱（`public/lua/glue.wasm`，约 272 KB；总包约 423 KB）执行：沙箱环境只暴露数学/字符串/表/基础函数与 `print` 捕获，不提供 `os`、`io`、`debug`、`package`、`require`、`dofile` 或宿主 JS 桥；用调试钩子限制约 300 万条指令、输出 600 字符、外层 2 秒超时，每次创建并关闭引擎。用户输入的文字只作为题目，不当作代码执行；沙箱结果作为隐藏事实，若失败则回退本地求值器。选 Lua 而非 QuickJS 的依据：wasmoon 解包约 459 KB（wasm 272 KB + JS 152 KB），小于 quickjs-emscripten-core 795 KB + wasmfile 650 KB 等组合；亦评估过“只会 JS/Lua”的轻量模型：JS 微调（SmolLM2-135M JS，269 MB safetensors、无明确许可）与 Lua/Luau 模型（`rohinp/lua-codegen-model` 359 MB+，Luau 0.5B–30B）都不满足 <151 MB 且非合规 ONNX；通用小模型 LaMini-T5-77M 与 SmolLM2-135M 生成 Lua 不可靠，浏览器 WASM 兼容性最终决定选型：`Falcon-H1-Tiny-Coder-90M` 的 q4f16 在浏览器 WASM 下报 `Kernel not found`，q4 在 WASM 下报缺少 `GatherBlockQuantized`，WebGPU 在无头 SwiftShader 下也因 buffer map 失败；因此改用标准算子、能在浏览器 WASM 运行的 `SmolLM2-135M-Instruct` int8（约 139 MB，Apache-2.0，仍小于主模型 151 MB），对直接算式可生成合法 Lua，复杂题失败时由本地求值器兜底。
- **图片与可选视觉观察**：Composer 可添加最多 4 张图片（单张 ≤12 MB），仅发图片也可发送；Blob 存 IndexedDB `haidass-attachments-v1`，消息与最近 100 条聊天记录只保存附件元数据并在时间线显示缩略图。未下载/未启用视觉模型时不会自动下载，只提示大小；首次在设置点击确认后下载 `SmolVLM-256M-Instruct` q4f16（约 194 MB），启用状态存 `hd-vision-enabled-<key>`。只有启用且已缓存时才观察第一张图，生成短观察/OCR 文本作为隐藏参考，不写入记忆或内心活动，限制 64 token/25 秒并释放模型。评估过的替代：SmolVLM-500M 体积约 357 MB+，Moondream2 无合适轻量 ONNX（社区 ONNX 更大），均未采用。
- **下载与流量提示**：首次必需内容只需确认页一次点击；主模型权重和嵌入大文件按 8 MB Range 分块写入 Cache Storage，中断后下次只请求缺失分块（静态服务不支持 Range 时回退普通流式下载）。额外模型下载由用户点击触发并显示 MB/进度/网络流量提示；小型/视觉模型来自 `https://hf-mirror.com/`（CORS 已验证），缓存键存于 `haidass-model-v1`，清除模型缓存会清空整个 `haidass-model-v1`（主模型、嵌入、全部可选模型及 Hugging Face/hf-mirror/ModelScope 下载项），不删除 `haidass-shell-*`、知识包、图片附件或聊天/设置；缓存与存储边界见 [docs/browser-cache-boundaries.md](docs/browser-cache-boundaries.md)。知识包随站点静态文件分发。无后台自动更新，下载失败/缓存不完整提示重试，不自动回退云端模型。
- **本地模型 token 预算**：不按云端成本压缩回复；默认 `maxNew` 为 512（上限 1024），上下文上限 2048，记忆检索预算提升到 prompt 预算的 25%（上限 480 tokens），让本地模型有足够空间生成完整、自然的多句回复。
- **纯 emoji 回复**：不使用关键词到 emoji 的映射，也不自动追加表情或表情包；纯 emoji 输出允许，清洗不会丢弃 emoji，ChatArea 以 44–48px 显示独立 emoji 消息，助手 emoji 消息保留在模型上下文中。
- **离线语音**：语音输入使用本地 Whisper-Base 量化 ONNX 模型（Transformers.js WASM，约 80 MB，首次确认后下载并缓存；不调用浏览器 SpeechRecognition，也不回退云端）。麦克风以回声消除/降噪/自动增益持续采集，优先用 AudioWorklet 在音频线程取帧（不支持时回退 ScriptProcessorNode），16 kHz 重采样、带前置缓冲的 RMS VAD 分段；说话中约每 0.8 秒用缓冲产出临时识别并写入输入框（同一时刻仅一个临时识别，完成后取最新缓冲，避免任务堆积），静音 1 秒提交最终识别并自动发送；最长 20 秒强制提交。助手朗读时麦克风保持开启，按文本重叠过滤朗读回声；持续检测到语音约 180ms 即打断当前生成与慢模型并停止朗读，不等识别结果返回；用户真实说话/输入可打断生成与朗读。助手朗读按句流式：中文使用内置的绿豆 TTS（`di404/lvdou-tts`，约 130 KB 的 WebAssembly 语音模型与 G2P），无需下载或联网，在 Web Worker 中合成后用 `AudioContext` 播放；英文或合成失败、环境不支持时回退浏览器 `speechSynthesis`；说话或输入会立即停止当前音频并取消排队合成。设置与提示文案只描述内置与回退方式，不暴露模型名或实现细节。
- **可安装 PWA 与离线**：Service Worker 预缓存应用壳、图标与本地 `ort/` 资产（ONNX Runtime Web）；`/model*` 请求不进入 SW 缓存，由应用自己的 Cache Storage 管理；manifest、tokenizer 也缓存并支持离线回退；已加载模型离线可用。
- **Agent 运行时与外部 prompt**：`agent-runtime/` 是通用全双工异步实时长思维链运行时的 Rust 核心：`session.rs` 提供平台无关的事件→动作状态机（并发 lane、打断/取消、不可回退可见日志、私有长思维链步骤与预算、空闲时本地模型组合预测/总结/反思），`bridge.rs`/`wasm.rs` 提供 JSON 命令式 wasm ABI；并提供可插拔模块（`OutputPolicy`、`QuickReplyPolicy`、`PromptProvider`、`AgentRuntime`）；与具体 agent 无关的 prompt 不写在运行时或 UI 代码里，按模型档案放在 `frontend/config/models/*.json`（含 `model_id`、语言、`supports_quick_reply` 与各阶段 prompt），实验宿主按当前模型加载对应档案。
- **设置与界面**：设置分为“对话”“模型与下载”“关于”分页（支持键盘方向键切换）；“对话”包含身份、后台主动对话、浏览器通知、对话记忆与调试，“模型与下载”包含下载缓存、知识库、语音与各可选模型（需要更新的模型在设置按钮、分页与模型标题处显示小红点提示），“关于”包含隐私政策、使用声明与许可。不显示温度、Top-P、生成长度、重复惩罚、后端等技术项（默认温度中文 0.3 / 英文 0.4）。聊天/记忆/设置使用“保存”，下载内容使用“缓存”。支持中英文文案、深浅色、移动端安全区、触控目标 ≥ 44px、可滚动弹窗与吸底操作栏。
- **记忆页与移动端思维链**：设置→对话→“查看记忆”打开只读记忆页，显示条目内容、角色、时间、向量类型/维度，并可用同一 `MemoryVectorStore` 做语义相似度搜索；打开记忆页时关闭设置，不叠加二级模态框。移动端思维链不再占用对话下方半屏，改为顶栏按钮打开全高弹窗，关闭后回到对话。所有 Dialog/AlertDialog/下载确认弹窗统一 `overflow-hidden`，避免页脚或滚动区域破坏圆角。
- **隐私与合规文案**：应用内弹窗与仓库文档包含隐私政策（GDPR/UK GDPR/瑞士 FADP/加州 CCPA-CPRA/巴西 LGPD/中国 PIPL 权利说明）、使用声明与许可证说明；模型/组件许可见 [LICENSES.md](LICENSES.md)。

## 演进与形态约束

- 浏览器端与原生端长期并行维护；浏览器端保持现有 Web 应用与本地推理能力，不因原生路线停止演进。
- 原生端渐进分阶段：阶段 1 用 Tauri 复用现有 Web 界面；阶段 2 用 GPUI 原生界面替换 Web UI；阶段 3 支持移动端。每个阶段保持现有应用可运行、可验证，不一次性重写。
- 原生统一应用框架的方向是运行时层 + GPUI 原生 UI 层、运行时层可替换；qzjs 是候选运行时路线，它最终作为统一应用运行时框架还是仅作为嵌入式系统支持，取决于未来在嵌入式系统上的实际运行情况和维护需求，当前不把推理核心绑定到任何一个运行时。
- Rust 推理核心保持平台无关、UI 与传输解耦：浏览器侧通过 wasm worker，原生侧通过宿主绑定/IPC 接入；核心提前考虑移动端与嵌入式约束（wasm/native 双目标、内存与会话上限、后台挂起、通知/音频/存储可插拔能力），但不提前实现移动壳或嵌入式适配。
- 以上为演进设计约束，不作为当前实现承诺；当前版本仍以浏览器端为准。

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

# 3. 构建通用 agent 运行时 WASM（仓库已包含产物 frontend/public/haidass_agent_runtime.wasm，可跳过）
cd agent-runtime
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/haidass_agent_runtime.wasm ../frontend/public/haidass_agent_runtime.wasm
cd ..

# 4. 下载并转换对话模型（默认从 hf-mirror.com 下载到 web/model 与 web/model-zh）
python3 scripts/convert.py
# 5. 下载并准备本地 BGE 记忆/路由模型（约 103 MB / 111 MB）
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
runtime-core/            平台无关 Rust 推理核心（协议/trait/turn 状态/提交/指标）
agent-runtime/           Rust 通用 agent 运行时（可插拔模块、外部 prompt 配置、对话清理/快答策略）
frontend/config/models/  按模型配置的外部 prompt 档案（不同模型可独立配置）
frontend/                React + Vite + Tailwind + shadcn/ui 前端
  public/haidass_engine.wasm   WASM 构建产物
  public/haidass_agent_runtime.wasm  Agent 运行时 WASM（JSON 事件/动作 ABI）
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
- **BGE 记忆**：使用 `@huggingface/transformers` + `onnxruntime-web`，模型与 ORT wasm 全部本地加载（`web/ort/`，无 jsdelivr 请求）；`allowRemoteModels=false`，缓存走自定义 Cache Storage；BGE 加载失败回退主模型 token embedding。知识包向量与路由原型复用同一本地 BGE；BGE 不可用时知识包使用 token 回退嵌入。
- **离线元数据**：manifest/tokenizer 也先走网络写入 Cache Storage，失败时读缓存，离线刷新可用。
- **上下文注入顺序**：一条 `system` 隐藏消息（角色风格 + 身份 + 图片观察 + 计算事实 + 知识参考 + 检索到的记忆）→ 保留的历史消息 → 当前消息；预算计算计入系统消息；不再插入伪造确认轮或指引轮，不过滤助手纯 emoji 消息。新增的隐藏块不写入记忆、内心活动或聊天记录。
- **对话模拟 / 主动 / 通知**：`conversation.ts` 记录话题、意图、`innerThought`/`innerThoughts` 与 `pendingThoughts`；每轮先生成并保存私密内心想法，再用 `buildReplySystem()` 的干净系统风格指令生成可见回复（内心想法不注入回复提示词、不展示、不外泄；`dialogue.ts` 的 `INNER_LEAK_RE` 过滤相关泄漏句）；所有回复均由模型生成，无本地固定回复、无 emoji 映射、无伪造指引轮；`sanitizeAssistantReply()` 过滤提示词回声、AI 自我暴露和内心想法/上下文泄漏，空结果不显示。主动生成时 `buildProactiveSystem()` 作为系统指令、`proactiveCue()` 作为最后隐藏提示，不写入聊天记录；只对清洗后的 `sanitizeProactiveReply()` 结果做去重（最近 8 条）与显示，生成过程不把原始流写入 `streaming`；不再用预设追问模板兜底；`isDuplicateThought()` 相同内容跳过保存并继续计时。无用户输入时按周期继续积累待说想法（`pendingThoughts` 最多 5 条），通知仅在 `document.hidden` 且已授权时由 `new Notification` 或 Service Worker `showNotification` 发送。
- **PWA**：`vite.config.ts` 构建插件把带 hash 的资源、图标、manifest、`ort/` 写入 `web/sw.js`；导航网络优先回退缓存 `index.html`，同源静态缓存优先，`/model[^/]*/` 交给应用缓存。
- **存储键**：Cache `haidass-model-v1`（主模型/嵌入分块与可选模型）；IndexedDB `haidass-knowledge-v1`（知识包与向量）、`haidass-attachments-v1`（图片 Blob）；`hd-settings-<key>`、`hd-messages-<key>`、`hd-memory-<key>`、`hd-convo-<key>`、`hd-inner-<key>`（调试时间线映射）、`hd-vision-enabled-<key>`、`hd-onboard-<key>`、`hd-notify-<key>`、`hd-autospeak-<key>`；`hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`、`hd-essential-knowledge-<lang>`。旧 `hd-confirm-<key>` 不再读取，也不触发下载。

## 验证

- `cd frontend && npx tsc -b`、`npm run lint`（仅既有 shadcn fast-refresh 警告）、`npx vite build --emptyOutDir false` 通过。
- agent-browser 无头 Chromium 已验证：
  - 品牌与文案：中文标题/页头“闲聊”、英文“Small Talk”；设置内无温度/Top-P/最大长度/重复惩罚/后端字样；下载确认、缓存、加载进度显示 MB；聊天/记忆用“保存”、下载内容用“缓存”。
  - 下载同意：未缓存时确认页无勾选框，按钮“下载并开始聊天（约 254 MB）”，正文写明会使用网络流量、移动网络可能产生费用；点击前 0 个模型请求；模拟写入旧 `hd-confirm-zh=1` 并清空 Cache Storage 后刷新仍停在确认页、无自动下载；下载完成后刷新直接进入对话（不出现确认页、0 个权重/embed 下载）。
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
  - 全双工改造验证（无 WebGPU 适配器的无头 Chromium，WASM 路径）：主模型在 `chat-worker` 中用共享权重创建 `chat`/`stage` 会话，聊天回复正常流式完成（`main-1` lane chat，约 10.7s）；回复 prefill 期间发送新消息打断并排队，worker 返回 `cancelled`，取消确认延迟约 174ms，未产生半截重复消息，随后排队消息继续完成并正常保存；普通聊天轮实测 `stage` 内心活动与 `chat` 可见回复并行（`main-2` stage `concurrent:true`），随后 `main-3` chat 完成并正常保存；指标包含首 token 延迟、总耗时、`cancelAckMs`、`queueWaitMs`、`heapMB` 与 `droppedTokens=0`。WebGPU 两个真实会话并发（`chat`+`stage`）在无 adapter 环境无法实测，待真实 GPU 验证；慢模型 delta/cancel 仍只能在支持 WebGPU 的设备上实测。
  - 稳定流式/语音队列验证（无头 Chromium，WASM）：可见文本快照依次为 `Thinking…` → `That’s a nice pause.` → `That’s a nice pause. I’m ready.`，已显示前缀不被缩短或回退，未稳定草稿不出现在 DOM；`speechSynthesis` stub 记录 `speak` 按前一条 `utterance.onend` 串行触发，取消时清空；`window.__smallTalkMetrics()` 仍输出 `main-*` 指标且 `droppedTokens=0`；`engineRegistry` 在无 WebGPU adapter 时回退 WASM 初始化并正常生成。
  - 设置模态框与调试内心（浏览器实测）：桌面 1365×768 与移动 390×844 下设置弹窗外层 `overflow:hidden` 保持圆角，内层滚动且底部操作条始终在弹窗内；通过设置开关持久化 `debugShowInner:true` 后发送“你好呀”，DOM 出现 `[data-inner-activity="true"]` 并在完成后保存 `hd-inner-zh`。KV 复用实测 chat lane 指标 `reusedTokens:64`。
  - 本轮验证（浏览器无头实测）：`计算 (5+7)*3` 直接回复 36，`解方程 2x+3=7` 回复 `x = 2`，`x^2-5x+6=0` 回复 `x = 2 or 3`；基础知识库自动安装为 `guide-zh`/`guide-en`，内容更新并提升版本到 `2026.12.2` 后会覆盖旧条目，停用状态保留，删除标记不触发重装；知识包记录和条目均无 `license` 字段，设置只显示来源，许可只在“许可证说明”入口；引导第 4 步在通知/麦克风被拒绝或不支持时显示对应说明，拒绝麦克风后关闭弹窗仍可聊天并在输入区显示状态提示；`fast-worker` 已移除，聊天只加载一份主模型。当前无头环境 `navigator.gpu` 无可用 adapter，慢模型选项按预期隐藏，因此 Qwen3.5-0.8B WebGPU 加载、MTP 投机解码及其回退路径尚未在真实 GPU 环境实测（已做 ONNX hidden 输出补丁字节级验证与 TypeScript/lint/构建验证）。早期验证（数学、故事、知识检索、沙箱、本地语音等）记录见提交历史。
