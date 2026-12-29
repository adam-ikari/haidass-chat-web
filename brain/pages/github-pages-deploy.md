---
id: github-pages-deploy
title: "GitHub Pages 静态部署与 CI 构建权重"
category: decision
status: active
tags: [deploy, github-pages, ci]
created: "2026-12-29T10:05:21"
updated: "2026-12-29T13:46:08"
---

<!-- compiled_truth -->
## 部署方式

仓库：`adam-ikari/haidass-chat-web`（public，默认分支 `main`），站点地址 `https://adam-ikari.github.io/haidass-chat-web/`。

- `.github/workflows/pages.yml`（push `main` 或手动触发）：安装 Python/numpy、Rust wasm 目标、Node 22（npm 缓存指向 `frontend/package-lock.json`）→ 构建 Rust WASM 并复制到 `frontend/public/haidass_engine.wasm` → `cd frontend && npm ci && npm run build`（`ONNXRUNTIME_NODE_INSTALL: skip`）输出 `web/` → 恢复模型缓存（`.model-cache`、`web/model`、`web/model-zh`、`web/model-embed-zh`、`web/model-embed-en`）→ 未命中运行 `scripts/convert.py` 与 `scripts/convert_embed.py`（`HF_ENDPOINT=https://huggingface.co`）→ 确保 `web/.nojekyll` → 上传 `web/` → `actions/deploy-pages`。build job 20 分钟、deploy job 10 分钟，`concurrency` 取消旧部署。
- 子路径约束：站点在 `/haidass-chat-web/` 下，Vite 必须设置 `base: './'`；模型、tokenizer、ort 资产、BGE 模型均用相对路径。线上更新用 `?v=` 或清缓存避免 GitHub Pages 10 分钟 CDN 旧 index。
- 顺序约束：模型缓存必须在 frontend 构建之后恢复，否则会被 Vite `emptyOutDir` 删除；缓存 key 升为 `haidass-models-v2-` + `scripts/**`、`engine/src/**`、`engine/Cargo.toml` 哈希；主模型与两套 BGE 模型一起恢复/生成。
- 权重不入 Git（`.gitignore` 排除 `web/`、`web/model*`、`web/model-embed-*`、`frontend/public/model*`、`frontend/public/model-embed-*`、`.model-cache/`），绕过 100 MB 单文件限制；Pages 站点总量约 395 MB（两套主模型 + 两套 BGE + ORT 资产）；`frontend/public/haidass_engine.wasm` 保留在仓库。
- 当前环境直连 github.com 的 git 协议被阻断，提交通过 GitHub REST API（Git Data API）写入 `main`；token 位于 `~/.config/gh/hosts.yml`（推送前核对本地 HEAD parent 等于远端 main）。


## Timeline

- time: 2026-12-29T10:05:21
  kind: decision
  summary: "Created this page: GitHub Pages 静态部署与 CI 构建权重"
  source: "2026-12-29 GitHub Pages 部署"
  affects: [github-pages-deploy]

- time: 2026-12-29T10:05:21
  kind: decision
  summary: "确定用 GitHub Actions 构建站点并由 Pages 发布"
  source: "2026-12-29 GitHub Pages 部署"
  affects: [github-pages-deploy]

- time: 2026-12-29T10:12:17
  kind: decision
  summary: "记录 CI 缓存与浏览器确认下载行为"
  source: "2026-12-29 浏览器用户体验调整"
  affects: [github-pages-deploy]

- time: 2026-12-29T10:13:13
  kind: decision
  summary: "记录 CI 缓存构建与模型产物的优化"
  source: "2026-12-29 CI 优化"
  affects: [github-pages-deploy]

- time: 2026-12-29T11:12:14
  kind: decision
  summary: "更新为 React 构建 + WebGPU 前端与模型缓存恢复顺序"
  source: "2026-12-29 前端迁移"
  affects: [github-pages-deploy]

- time: 2026-12-29T11:12:14
  kind: decision
  summary: "CI 增加 Node/前端构建，模型缓存恢复到构建之后并确保 .nojekyll"
  source: "2026-12-29 前端迁移"
  affects: [github-pages-deploy]

- time: 2026-12-29T11:18:51
  kind: decision
  summary: "补充 Vite base 相对路径约束以适配 Pages 子路径"
  source: "2026-12-29 线上复测"
  affects: [github-pages-deploy]

- time: 2026-12-29T11:18:51
  kind: evidence
  summary: "线上复测发现根绝对 /assets 在子路径 404，改为 Vite base './'"
  source: "2026-12-29 线上复测"
  affects: [github-pages-deploy]

- time: 2026-12-29T13:46:08
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [github-pages-deploy]
