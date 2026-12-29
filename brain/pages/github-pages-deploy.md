---
id: github-pages-deploy
title: "GitHub Pages 静态部署与 CI 构建权重"
category: decision
status: active
tags: [deploy, github-pages, ci]
created: "2026-12-29T10:05:21"
updated: "2026-12-29T10:12:17"
---

<!-- compiled_truth -->
## 部署方式

仓库：`adam-ikari/haidass-chat-web`（public，默认分支 `main`），站点地址 `https://adam-ikari.github.io/haidass-chat-web/`。

- `.github/workflows/pages.yml` 在 push 到 `main` 或手动触发时：构建 Rust WASM 引擎 → `scripts/convert.py` 从 huggingface.co 下载并转换 en/zh 两个模型（约 302 MB）→ `actions/upload-pages-artifact` 上传 `web/` → `actions/deploy-pages` 发布。
- 权重不提交进 Git（`.gitignore` 排除 `web/model*`），避免 GitHub 单文件 100 MB 限制与仓库膨胀；Pages 站点总量约 305 MB（< 1 GB 上限）。
- workflow 用 `actions/cache@v4` 缓存 `.model-cache`（键含 `scripts/haidass_common.py` 哈希），避免重复部署重复下载 600 MB 原始权重。
- 浏览器端按需下载并要求确认：未确认时不请求任何模型文件，点击确认后自动下载所选模型（一次一个）；确认状态存 `localStorage`。权重仍由本站静态托管，支持 `?model=en|zh` 直达（未确认时先显示确认卡片）。
- 前端全部使用相对路径，适配项目页子路径 `/haidass-chat-web/`；`web/.nojekyll` 随站点发布。
- 当前环境直连 github.com 的 git 协议被阻断，提交通过 GitHub REST API（Git Data API）写入 `main`；token 位于 `~/.config/gh/hosts.yml`，API 可用。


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
