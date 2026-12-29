---
id: github-pages-deploy
title: "GitHub Pages 静态部署与 CI 构建权重"
category: decision
status: active
tags: [deploy, github-pages, ci]
created: "2026-12-29T10:05:21"
updated: "2026-12-29T10:05:21"
---

<!-- compiled_truth -->
## 部署方式

仓库：`adam-ikari/haidass-chat-web`（public，默认分支 `main`），站点地址 `https://adam-ikari.github.io/haidass-chat-web/`。

- `.github/workflows/pages.yml` 在 push 到 `main` 或手动触发时：构建 Rust WASM 引擎 → `scripts/convert.py` 从 huggingface.co 下载并转换 en/zh 两个模型（约 302 MB）→ `actions/upload-pages-artifact` 上传 `web/` → `actions/deploy-pages` 发布。
- 权重不提交进 Git（`.gitignore` 排除 `web/model*`），避免 GitHub 单文件 100 MB 限制与仓库膨胀；Pages 站点总量约 305 MB（< 1 GB 上限）。
- 前端全部使用相对路径，适配项目页子路径 `/haidass-chat-web/`；`web/.nojekyll` 随站点发布。
- 首次部署通过 API 启用 Pages：`POST /repos/adam-ikari/haidass-chat-web/pages {"build_type":"workflow"}`；workflow 中 `actions/configure-pages` 带 `enablement: true` 兜底。
- 当前环境直连 github.com 的 git 协议被阻断，提交通过 GitHub REST API（Git Data API）写入 `main`；token 位于 `~/.config/gh/hosts.yml`，API 可用。

## 注意

- Actions 每次部署都会重新下载约 600 MB 原始权重（未配置缓存）；后续可加 actions/cache 缓存 `.model-cache`。
- Pages 有 100 GB/月软带宽限制；单次访问两个模型各约 151 MB。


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
