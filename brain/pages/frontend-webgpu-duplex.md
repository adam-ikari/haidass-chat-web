---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-31T09:20:27"
---

<!-- compiled_truth -->
## 前端架构与界面

- React 19 + TS + Vite 8（base './'）+ Tailwind v4 + shadcn/ui + lucide-react；Zustand 5；WebGPU 优先、WASM SIMD 回退；输出 `web/`。
- 组件 Header/ChatArea/Composer/ModelGate/LoadingPanel/ErrorPanel/SettingsDialog/InfoDialog/OnboardingDialog/ConfirmDialogs/PausedPanel；Settings 含身份、主动对话、通知、记忆、思维链、缓存、法律文案。
- 下载同意与缓存自动进入；首次引导含名字输入/预设/随机（`hd-identity-<lang>`）与主动/通知开关（`hd-onboard-<key>`）；`onboardOpen` 暂停主动调度。
- 移动端安全区、16px 输入、≥44px 触控、弹窗可滚动/吸底、深浅色跟随系统；内部 Settings 持久化（`debugShowInner` 等）。界面遵守 Nielsen 十大原则：状态可见、用户语言、用户控制、一致性、识别优于回忆、极简、错误恢复与帮助引导。

## 对话执行与全双工

- 每回合先解析 runtime `agent_mode.resolve` 得到 mode plan，执行角色只有模型执行器（`chat` / `story-expert` 等可用性由宿主声明）；思考系统、reply system/template、分段预算与续写间隔全部来自 plan。
- 快答优先：runtime 返回的 `Thinking` 请求延后到快答完成后才启动，避免私有思考抢占模型 worker；快答立即流式显示，随后私有思考在 stage lane 后台运行，完整回复基于思考与快答前缀继续。
- 快答/慢模型并行：WebGPU 且慢模型已缓存时，`quick_then_full` 轮在快答产生首个 token 后启动慢模型完整回答（快答优先获得主模型资源），快答通过后继续显示快答；慢模型完成后以完整回答替换快答并只提交一条助手消息。慢模型未缓存、非 WebGPU 或 `quick_only` 不提前启动，仍走原有回退/更正/跳过流程。
- 资源调度：快答优先；慢模型仅在首 token 后启动并复用 slow-worker 串行队列，新请求/打断取消旧任务；计算、知识检索、图片观察先完成再构建慢模型输入；后台持续思考在 busy/modelUpdating 时暂停；模型更新期间不发起对话。
- 全双工打断：`send` 在 busy 时立即计算 supplement policy（`duplex_input.plan_submit`）、保留已显示流为助手部分、递增会话轮次 epoch 并立刻启动新一轮；旧回合后续 await 全部按 epoch 丢弃，新输入气泡无等待出现并带 supplement 续写提示。输入队列仍支持多条 pending 消息。
- 思维链时间线：仅 `debugShowInner` 开启时显示；桌面（xl+）为 320px 侧栏，移动端不再在对话下方占半屏，改为 Header 顶栏 Brain 按钮打开全高弹窗（`100dvh - 1rem`，头部关闭按钮）；`buildThoughtForest` 将每条 assistant 回复（含 `innerMap` 回退）、历史 orphan、持续思考（按 `meta` 中 `cycle=` 分轮）、当前 pending 回合构建成森林。回复根下按记录顺序平铺展示（双工输入 → 回合决策 → 快答模型 → 私有思维链 / 慢模型补充或更正 → 回答校验），保留根节点与 mind 周期分组；条目支持 kind `duplex|fast|slow|jev|thought|verify|mind`、status `running|done|skipped|error`、`parallel` 标记、`durationMs` 耗时显示与递归折叠（button aria-expanded、折叠按钮含项数），头部显示总条数与 pending 脉冲；去除线性编号、下拉统计与“调试/JEV”面向用户文案。数据模型保持无 parentId。
- 弹窗与记忆页：Dialog/AlertDialog/DownloadPrompt 统一 `overflow-hidden` 裁切圆角并避免页脚/滚动条溢出；记忆页从设置打开时关闭设置，移动端宽度扣 2rem、无横向溢出。
- 快答/慢模型协作可见：fast 开始记录 running，完成后更新 tokens/耗时/status；慢模型（slow-worker 或回退主模型）补充或生成完整回答时记录 slow trace，与私有思考并行时标“并行”并显示耗时；慢裁决拒绝时用 `PROMPTS.quick_correction_cue` 要求核对并更正/补全快答，采用则替换可见快答且只提交最终助手消息（旧快答不再提交）；正常接受时慢模型以续写方式补充快答并合并为单条消息；`quick_only` 跳过慢模型时记录 slow skipped。
- 双工打断 trace：busy 时旧回合 pendingTrace 保留到 partial assistant 并追加 `双工打断` 条目；新回合根记录 `双工输入`（携带 supplement 续写）；旧 partial 回复保留自己的思维链。

## 主动节奏与推理后端

- 主动节奏频率为四档 `realtime`/`high`/`medium`/`low`（设置与引导均提供，文案实时/高/中/低）；`realtime` profile 目标能量 100、tau 9s、思考阈值 32、主动阈值 40、输入刺激 20、`minDelayMs=600`，空闲时持续思考并尽快回应；能量计算与下一次唤醒延迟由 runtime `background_mind` 模块执行，宿主仅存 profile 数值。
- 151 MB int8 per-row；WebGPU WGSL / WASM SIMD128；采样屏蔽 36800/≥36802，64 token 重复惩罚，EOS(0)/`<|im_end|>`(36801)。
- 记忆 schema v2：BGE 本地向量；内心想法与后台候选不进入普通上下文；故事模式使用独立故事模型与 runtime `segmented_generation` plan，EOS 自然结束不硬截断。
- 慢模型可选条目包含 MTP 投机解码：`SLOW_MTP_MODEL = qwen3.5-0.8b-mtp-onnx-webgpu`（`danyalmalik/Qwen3.5-0.8B-MTP-ONNX-WebGPU`，`mtp.json`/`model.onnx`/`model.onnx.data` 约 94MB）；`slow-runtime.ts` 仅在 `device==='webgpu'` 且 `loadMtpDrafter` 成功时启用 `runSpeculativeGeneration`，失败/无缓存自动回退普通解码；`slow-mtp.ts` 用 protobuf 补丁给主 ONNX 追加 hidden output，独立 WebGPU ORT 会话加载 MTP 头，每轮最多草拟 3 token，主模型批量验证与残差重采样。尚未在真实 WebGPU 上验证接受率/加速比，仅有 protobuf 补丁字节验证与前端构建检查。
- 缓存统计：`estimateCacheBytes` 遍历 `haidass-model-v1` 的缓存条目累计 Content-Length（缺省读 blob 大小），设置徽标与清除确认使用实测 MB（首次加载核心约 256 MB），不再只显示固定近似值。
- 语音见 [[streaming-voice-duplex]]；PWA 见 [[pwa-offline-shell]]；部署见 [[github-pages-deploy]]。

## 验证

- 真实浏览器（1440×960）：预置 duplex/fast/thought/slow/verify 5 条 trace，确认出现“双工输入 / 快答模型 / 私有思维链 / 慢模型补充 / 回答校验 / 并行 / 耗时 420ms / 耗时 1800ms”，记录顺序递增；根节点折叠按钮 `aria-expanded=true→false` 且子内容消失、再展开恢复；控制台日志为空。
- 移动端（360×780）预置 trace 树可见、页面横向溢出 0、控制台日志为空。
- 既有验证：模型就绪后发送“你好”，无 GPU 的 WASM CPU 环境约 123s 先显示快答，随后出现私有思考；忙碌中发送“请继续”400ms 内同时保留已显示助手部分与新增用户消息；忙碌中新建对话确认后 400ms 内回欢迎页、旧异步结果不再回写。


## Timeline

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "Created this page: React 前端、WebGPU 后端与双工对话模式"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "确定 React/shadcn/Tailwind/Zustand 前端、WebGPU+WASM 双后端、双工打断与持久化策略"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "确定 React+shadcn+Tailwind+Zustand、WebGPU/WASM 双后端、双工打断与会话持久化"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:32:18
  kind: decision
  summary: "设置入口与对话框统一命名为“设置”，描述涵盖生成参数与模型缓存管理"
  source: "2026-12-29 设置命名调整"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:32:18
  kind: decision
  summary: "设置入口命名调整"
  source: "2026-12-29 设置命名调整"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:58:21
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T12:26:37
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T13:45:32
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:02:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:20:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:26:37
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:34:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:51:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:55:42
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:59:07
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:00:54
  kind: decision
  summary: "新增本地 Jev 类语义路由（BGE 原型向量，无正则/关键词）、本地知识包（IndexedDB 正文+BGE 向量，隐藏参考注入）、故事大纲→流式正文、可选图片附件（IndexedDB）与按需小型计算模型：SmolLM2-135M-Instruct int8（约139MB，Apache-2.0）生成 Lua，wasmoon Lua 5.4 WASM 沙箱单次执行（无 os/io/debug/require/JS 桥，指令/输出/超时限制）；优先 WebGPU，失败回退 WASM；生成失败或本地求值器可解析时使用本地求值结果。浏览器实测：计算/故事/知识包/小模型下载与回退、图片上传；主模型对隐藏事实遵从有限。"
  source: README.md
  affects: [local-chat-product-experience, wasm-browser-engine]

- time: 2026-12-29T16:20:09
  kind: decision
  summary: "Jev 动态编排与裁决：decision.ts 新增 orchestration(quick_only|quick_then_full|full_direct)、answer(accept|revise|leak)、verify(correct|incorrect) 三组原型向量；快回答先生成≤36token候选并经 answer 裁决，通过才显示；quick_only 通过即结束，quick_then_full 后台并行跑计算/Lua沙箱/知识检索/图片观察，再生成完整回答替换并经 answer 裁决与一次重写；保存前 verify 判断正确性，错误时内部追加一轮对话生成修正消息。数值事实用确定性数字一致性兜底。"
  source: README.md
  affects: [local-chat-product-experience]

- time: 2026-12-29T16:30:40
  kind: decision
  summary: "去 AI 味与上下文连续性修复：buildChatSystem 移除会被小模型回声的“你是对方的朋友”，改为口语短句/只回应最后消息/记住已聊内容/客服套话清单与编造禁止；sanitizeAssistantReply 过滤元历史句子(刚才那版/没看到之前/记混等)与客服套话；Jev answer 原型补充这些失败样例并触发重写；空候选也重写。不引入固定回答表，仍由模型生成。"
  source: README.md
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:45:45
  kind: note
  summary: "设置里的可选下载说明只写用户收益、下载大小和可删除缓存，不提模型名、专家模型、路由、计算/故事/看图如何分配等技术细节。"
  source: frontend/src/lib/i18n.ts
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:51:02
  kind: note
  summary: "交互原则：对话是全双工，不是一问一答。用户可在生成/朗读/故事分段流式回复期间继续输入或说话；新输入触发打断并立即排队处理，Jev 对最新用户话语重新路由，后台专家任务可被新回合取代。故事可分段多次流式输出，每段之间也可被用户插入打断。"
  source: frontend/src/store/useChatStore.ts
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T17:14:26
  kind: decision
  summary: "语音输入改为本地 Whisper-Tiny q8 ONNX 流式识别（Transformers.js WASM，约 43.6MB，按需确认下载并缓存）；不再依赖浏览器 SpeechRecognition API；16k 采集、AEC、RMS VAD、900ms interim、750ms 静音提交；朗读时过滤回声并支持真实语音打断；提示容量由模型文件汇总动态计算。"
  source: "2026-12-29 本地语音模型"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T17:14:26
  kind: decision
  summary: "新增可选慢速聊天模型 Qwen2.5-0.5B-Instruct q4f16（约 490MB，WebGPU 优先/WASM 回退，仅非故事场景，带记忆与知识 grounding）；故事采用独立 TinyStoriesAdv_92M 中文小模型（本地 int8 ONNX 约 96MB，按需确认并缓存），Jev 新增 story_serial 编排，分 3 段流式多条消息并可打断；英文暂回退基础引擎。"
  source: "2026-12-29 模型分工与故事专家"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T18:03:34
  kind: decision
  summary: "故事专家改为独立 Web Worker 流式推理（避免 WASM 推理阻塞主线程/语音），主线程按 token 接收并通过终止 worker 实现打断；故事消息按句末截断减少跨段半句；Jev story 路由原型补充“给我讲个睡前故事”等并重新生成向量；故事转换脚本规范化 config.json 的 _name_or_path 以保证部署与客户端清单字节一致。"
  source: "2026-12-29 故事路由与下载修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T18:21:48
  kind: decision
  summary: "下载器增强：校验缓存文件 content-length 并剔除旧/损坏缓存，单文件重试一次并在失败时清理缓存，远程模型镜像失败时回退 huggingface.co，设置区分存储空间不足与网络失败提示。"
  source: "2026-12-29 下载失败修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:12:52
  kind: decision
  summary: "快模型定位为独立极小模型常驻 Worker，首 token 目标 <300ms，首句 12-24 token 立即流式展示；Jev 路由/质量裁决不阻塞首答，完整/慢速模型后台继续；当前主模型 quick 路径实测会阻塞主线程且首个可见回复超过 20s，不符合快模型要求，需独立 fast worker（候选复用已缓存的 SmolLM2-135M 权重或更小模型）。"
  source: "2026-12-29 实时首答架构"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:17:11
  kind: decision
  summary: "大文件下载流式 cache.put 在部分浏览器（如 Safari）可能失败；downloadSmallModel 增加第二次缓冲下载回退（读完全部字节后写入 Cache Storage），保留流式优先与重试/清理，兼顾内存与兼容性。"
  source: "2026-12-29 下载兼容回退"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:22:56
  kind: decision
  summary: "慢速模型主下载源改为 ModelScope 国内 CDN（https://www.modelscope.cn/models/onnx-community/Qwen2.5-0.5B-Instruct/resolve/master/，重定向到 cdn-lfs-cn-1.modelscope.cn，CORS Allow-Origin * 且支持 Range），缓存键仍为 hf-mirror resolve/main；回退 hf-mirror 与 huggingface.co。"
  source: "2026-12-29 大陆下载与跨域修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:44:23
  kind: decision
  summary: "下载评审修复：缓存状态校验 content-length/大小并清理坏项；候选源响应头大小不符时回退下一源；慢模型 483MB 通过 ModelScope CORS Range 8MB 分片下载并支持断点续传，slow customCache 按需合并分片；故事分片校验大小；语音/视觉增加 ModelScope 下载源。"
  source: "2026-12-29 评审修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T20:11:42
  kind: decision
  summary: "新增 fast Worker：主模型推理 WebGPU 优先、WASM 回退；quick/内心/完整回复优先在 Worker 生成，并加入空闲时持续预测用户下一句、预生成短回复、持续背景内心活动与预判命中复用（受允许后台预判开关控制）"
  source: "frontend/src/lib/fast-worker.ts, fast-model.ts, store/useChatStore.ts, conversation.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T20:23:01
  kind: decision
  summary: "全量推理异步化：慢模型/向量嵌入/语音识别/图像观察/计算模型分别迁入独立 Worker，主动消息与纠错走 fast Worker；主包不再加载 Transformers.js，主线程只保留调度、缓存、Lua 沙箱与失败回退"
  source: "slow-worker.ts, slow-runtime.ts, embed-worker.ts, speech-worker.ts, vision-worker.ts, calc-worker.ts, useChatStore.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T22:30:19
  kind: evidence
  summary: "GitHub Pages 对 JSON 响应 gzip 压缩，Content-Length 为压缩后长度；下载校验误按解压前长度拒绝同源故事模型。改为忽略压缩响应头长度、缓存写入剥离 content-encoding 并写入解压后字节数"
  source: "frontend/src/lib/small-model.ts, frontend/src/lib/vision.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T23:02:40
  kind: decision
  summary: "可选的更完整回复模型由 Qwen2.5-0.5B q4f16 换为 Qwen3-0.6B int8（约 625MB，禁用思考模式），限制慢模型历史为最近 10 条、采用推荐采样并抑制复读；旧 0.5B 缓存清理；快速回答被质量裁决拒绝时不再清空，慢模型生成前保持可见，仅在慢模型开始输出时自然替换"
  source: "frontend/src/lib/slow-spec.ts, slow-runtime.ts, slow-model.ts, frontend/src/store/useChatStore.ts, ChatArea.tsx"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:21:01
  kind: note
  summary: "全双工改造：主模型迁入 chat-worker 独占一份权重；WebGPU 拆 WebGpuModel(共享 w0/w1+pipelines)+WebGpuSession(独立 KV/act/位置)，WASM Rust 会话表共享权重区并新增 session ABI；chat/stage 两个独立队列/会话；slow-worker 改 delta token 与 cancel 取消确认；turn-state/commitTurn/input-session/stream-metrics 接入。"
  source: "2026-12-30 全双工实现"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:28:27
  kind: note
  summary: "方向：升级为可组合通用本地推理运行时，统一 Engine/Model/Session/Lane/StreamProtocol 与能力协商；权重共享、独立 KV、至少双 lane，慢模型独立权重/队列；下一步优先在真实 GPU 验证共享权重双 session 并发与长思考策略，再按需推进 MTP/投机解码、TTS 全链路背压。"
  source: "2026-12-30 用户方向总结"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:31:18
  kind: reversal
  summary: "方向调整为可移植 Rust 独立推理运行时：前端只做 UI/输入，运行时核心、模型/会话/lane/协议/turn 提交与指标迁入 Rust；停止在 TS store/worker 中继续堆叠模型或调度逻辑。"
  source: "2026-12-30 用户目标"
  affects: [frontend-webgpu-duplex, rust-portable-runtime]

- time: 2026-12-30T11:11:46
  kind: decision
  summary: "浏览器侧收口：可见流式只暴露稳定片段并保持 append-only，草稿不入 store/DOM；engine/backend.ts 以 EngineRegistry 按 WebGPU→WASM 顺序加载，worker 无后端分支；输入/语音草稿经 inputSession.updateDraft 记录修订；无 WebGPU 时回退 WASM 正常生成。TTS utterance 队列下沉到语音流并有界。"
  source: "frontend/src/lib/stable-stream.ts, engine/backend.ts, speech.ts, store/useChatStore.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:39
  kind: decision
  summary: "慢模型 KV 增量复用：engine Rust/WebGPU 会话新增 32 个 checkpoint（每 64 token 及请求完成保存 seq_pos/seg_start/prev_token/prev2_token/hist 快照，不复制权重/KV）；chat-worker 维护前缀元数据并选最长匹配恢复；输入草稿 600ms 防抖后只读预热，started 返回 reusedTokens，浏览器实测 chat lane 复用 64 token。"
  source: "2026-12-30 KV checkpoint 与草稿预热"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:40
  kind: decision
  summary: "慢模型 MTP 投机解码接入：主模型 ONNX 动态追加 final-norm hidden 输出，独立 WebGPU ORT 会话加载 Apache-2.0 Qwen3.5-0.8B MTP 头（并入慢模型下载/状态/删除与总大小）；每轮最多草拟 3 token、主模型批量验证并残差重采样，失败/无缓存自动回退普通解码；无 WebGPU 环境未真实运行 GPU MTP，仅完成 protobuf 补丁字节验证与 tsc/lint/build。"
  source: "frontend/src/lib/slow-mtp.ts, slow-speculative.ts, slow-runtime.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:40
  kind: note
  summary: "设置弹窗改为外层 overflow-hidden 保圆角/高度、内层滚动；非停止聊天轮始终生成 stage inner 以支持调试时间线显示（skipSlow 不再跳过），真实设置开关与 DOM 已验证。"
  source: "SettingsDialog.tsx, useChatStore.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T16:09:56
  kind: decision
  summary: "记录全双工即时打断、快答优先、随时新对话、模式 plan、实测缓存统计与主动思维时间线"
  source: "frontend/src/store/useChatStore.ts, frontend/src/components/, 浏览器验证"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T21:56:36
  kind: decision
  summary: "第一性原理解耦：前台回合取消归 TurnRun（halt/detached/epoch 三元状态，无全局 stopRequested），所有 shouldStop/setVisible/trace 均按当前回合裁决；busy 抢占 await 后重读最新 state 并直接传递 supplement；后台连续思考用 activeContinuousRun/runId 串行，pause 不再提前释放运行标志；新对话无论是否 busy 都重新调度；删除 TS fallbackModePlan，mode 只由 runtime agent_mode.resolve 解析。"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/energy.ts"
  affects: [frontend-webgpu-duplex, agent-runtime]

- time: 2026-12-30T22:12:24
  kind: decision
  summary: "宿主消费 runtime TurnPlan 执行 quick/story/runtime 分支并删除 legacy 快速草稿重复引擎；decision.ts 仅返回语义原始裁决；calc 本地可答由 plan.direct_answer 驱动直接输出。"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/decision.ts"
  affects: [frontend-webgpu-duplex, agent-runtime]

- time: 2026-12-30T22:32:46
  kind: decision
  summary: "新增整页暂停使用：Header 暂停按钮进入 paused 阶段，取消前台/后台任务与语音，dispose 主引擎/记忆嵌入/story/slow/runtime wasm 并释放向量内存，保留聊天记录与 Cache API 缓存；继续使用时 loadModel 从本机缓存重建运行时就绪。"
  source: "frontend/src/store/useChatStore.ts, frontend/src/components/PausedPanel.tsx, frontend/src/components/Header.tsx, frontend/src/App.tsx, frontend/src/lib/agent-runtime.ts, frontend/src/lib/embed-model.ts, frontend/src/lib/memory.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T22:53:06
  kind: decision
  summary: "整页暂停时同步清空思维链：清除 debugTraceMap/mindTrace/innerMap 与对应 localStorage、对话状态中的 innerThoughts/pendingThoughts/prediction/backgroundThought，以及连续-thinking 的 runtime 快照；保留聊天记录与会话话题。"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/debug-trace.ts, frontend/src/lib/conversation.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T22:57:56
  kind: reversal
  summary: "更正：整页暂停保留对话、思维链与 runtime 快照；仅新建对话清空思维链（内存与 localStorage 的 thoughtTraceMap/mindTrace/innerMap，并重置 conversation 状态）。debugTrace 统一更名为 thoughtTrace（文件 thought-trace.ts，state thoughtTraceMap，类型 ThoughtTraceEntry，存储键 hd-thought-trace-* 兼容迁移旧 hd-debug-trace-*）。"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/thought-trace.ts, frontend/src/lib/conversation.ts, frontend/src/components/ChatArea.tsx"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T00:09:04
  kind: decision
  summary: "同步思维链分支树与 Nielsen 交互约束"
  source: "2026-12-31 思维链树形展示"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T00:09:04
  kind: decision
  summary: "思维链展示由线性时间线改为按来源分叉的森林/树：每条回复、历史 orphan、持续思考按 cycle 分轮、当前 pending 各为根，根下按 kind 分叉；支持递归折叠、总条数与项数可见、近底自动滚动、空状态引导、aria-expanded；移除线性编号与“调试/JEV”文案，遵循 Nielsen 原则。"
  source: "frontend/src/lib/thought-tree.ts, ChatArea.tsx, i18n.ts; Playwright 1440 与 360 验证"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T00:41:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T00:41:05
  kind: decision
  summary: "思维链改为按记录顺序平铺时间线，新增双工输入/快答/慢模型补充/慢模型更正快答/并行/耗时条目；双工打断保留旧回合 trace，quick_only 记录慢模型跳过"
  source: "thought-trace/thought-tree/ChatArea/useChatStore; Playwright 1440 与 360 验证"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T07:52:22
  kind: decision
  summary: "更新移动端思维链全高弹窗、弹窗圆角裁切与快答/慢模型并行"
  source: "2026-12-31 界面与并行修正"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T07:52:22
  kind: note
  summary: "移动端思维链改为 Header 按钮打开全高弹窗（不再半屏挤压对话）；Dialog/AlertDialog/DownloadPrompt 统一 overflow-hidden 保圆角；WebGPU 慢模型在 quick_then_full 快答期间提前启动，完成后替换快答为单条助手消息。"
  source: "2026-12-31 界面与并行修正"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T07:52:22
  kind: note
  summary: "新增可选知识包 poetry-zh（唐诗宋词）：245 条（176 首唐诗含部分白话释义 + 69 首宋词），约 0.12 MB，整理自 chinese-poetry（MIT）；不随首次安装自动安装。"
  source: "2026-12-31 唐诗宋词知识包"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T09:20:27
  kind: decision
  summary: "补充快答优先与资源调度约束"
  source: "2026-12-31 资源调度"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-31T09:20:27
  kind: note
  summary: "资源调度：慢模型改在快答首 token 后启动、复用 slow-worker 串行队列并随打断取消；快答优先；后台思考/模型更新期间不争抢对话资源。"
  source: "2026-12-31 资源调度"
  affects: [frontend-webgpu-duplex]
