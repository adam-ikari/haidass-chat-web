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
- **对话记录持久化**：按模型保存在 `localStorage`（`hd-messages-<key>`，保留最近 100 条），刷新后恢复；新对话需确认后清空。
- **采样设置**：Temperature、Top-P、最大生成长度、重复惩罚按模型单独保存，附恢复默认与清除当前模型缓存（二次确认）。
- **界面**：React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui（Radix）+ lucide-react，全局状态由 Zustand 管理；深浅色跟随系统，移动端自适应、触控目标 ≥ 44px、键盘可达。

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
  src/lib/engine/        webgpu.ts（WGSL 后端）、wasm.ts、weights.ts
  src/lib/               config、tokenizer、i18n、cache、loader、inference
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
- **上下文**：2048 tokens；超长时按轮次丢弃最早消息，再截断；生成上限取设置值与剩余窗口的较小值。
- **缓存与存储键**：Cache Storage `haidass-model-v1`；确认 `hd-confirm-<key>`；设置 `hd-settings-<key>`；对话 `hd-messages-<key>`（`key` 为 `en` 或 `zh`）。
- **模型选择**：无跨模型切换控件；`?model=` 覆盖浏览器语言默认值。清除缓存同时移除确认标记，下次需重新确认下载；另一模型缓存不受影响。
- **错误恢复**：加载失败显示可展开详情、重试与清除缓存并重试；生成失败回滚本轮用户消息并把输入内容还回输入框。

## 验证

- `cd frontend && npm run build`（`tsc -b && vite build`）通过。
- 浏览器端（Chromium + Playwright）已验证：
  - 中文/英文界面与模型隔离；未确认前无任何模型请求；确认后仅请求当前模型资源并缓存；刷新命中缓存无 `weights.bin` 网络请求。
  - WebGPU 可用时后端为 WebGPU 并输出正确结果（中文 `1+1` → `等于2。`，与 WASM 贪心输出一致）；不可用时自动回退 WebAssembly SIMD 并正确生成（中文 `带了68元…` → `等于49。`）。
  - 对话持久化刷新恢复、生成中输入并发送直接打断、新对话/清除缓存二次确认、设置持久化、移动端 390px 无横向溢出。
