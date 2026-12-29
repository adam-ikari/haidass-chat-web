---
id: pwa-offline-shell
title: "PWA 可安装与离线应用壳"
category: decision
status: active
tags: [pwa, service-worker, offline, manifest, install]
created: "2026-12-29T12:15:16"
updated: "2026-12-29T12:15:16"
---

<!-- compiled_truth -->
## 决策

- 支持 PWA 安装与离线启动，不新增任何 npm 依赖：manifest、图标、Service Worker 全部静态资源，构建时由 `frontend/vite.config.ts` 内的 `pwaServiceWorker()` 插件生成 `sw.js`。
- 站点同时部署在 GitHub Pages 子路径 `/haidass-chat-web/` 与本地根路径；所有 PWA URL 使用相对路径（`start_url/scope: "./"`、sw 注册 `new URL('./sw.js', document.baseURI)`、precache 相对 SW scope），不写死根路径。

## 实现

- **Manifest**：`frontend/public/manifest.webmanifest`，`name: Haidass Chat 2.0`、`short_name: Haidass`、`display: standalone`、`start_url/scope: "./"`、theme/background 色；图标 `public/icons/icon-192.png`、`icon-512.png`（any）、`icon-maskable-512.png`（maskable）、`apple-touch-icon.png`。`index.html` 添加 manifest/theme-color（light/dark media）/apple-mobile-web-app 元信息与相对 favicon。
- **Service Worker 生成**：`frontend/src/service-worker.template.js` 以 `__PRECACHE__` / `__VERSION__` 占位；Vite 构建插件收集 bundle 文件（含 hashed JS/CSS/字体）+ 静态入口（`./`、`./index.html`、favicon、manifest、icons、`haidass_engine.wasm`），计算内容 hash 作为版本，emit `web/sw.js`。不预缓存模型文件。
- **缓存策略**：`haidass-shell-<version>` 缓存应用壳：
  - install：`cache.addAll(PRECACHE)` + `skipWaiting()`；activate：仅删除旧 `haidass-shell-*` 缓存（不碰应用的 `haidass-model-v1`）+ `clients.claim()`。
  - 导航请求（`request.mode === 'navigate'`）：网络优先，成功时更新缓存的 `index.html`；离线/失败回退缓存的 `index.html`。
  - 同源静态 GET：cache-first，未命中再网络并写回缓存；忽略查询串匹配。
  - `/model` 与 `/model-zh/` 请求不拦截（直接放行），模型 151 MB 由应用自身 Cache Storage 缓存与版本键管理，避免重复存储。
- **注册**：`src/main.tsx` 仅在 `import.meta.env.PROD && 'serviceWorker' in navigator` 时于 `load` 事件注册 `sw.js`，`updateViaCache: 'none'`，失败静默忽略；开发模式不注册，避免热更新被旧 SW 干扰。
- **离线能力**：shell + hashed 资源 + wasm 可离线加载，界面/历史/向量记忆在 localStorage，已下载模型在 Cache Storage，因此安装后断网可重新打开应用并继续已缓存模型对话。

## 验证

- Chromium `Page.getInstallabilityErrors` 返回空数组（manifest name/start_url/display/icons 192+512 与 SW fetch handler 均满足安装条件）。
- SW 预缓存 18 项（index、hashed JS/CSS/字体、favicon、manifest、4 个图标、wasm），不包含 `/model*`。
- 离线（`context.set_offline(true)`）刷新：应用壳从 SW 缓存恢复，模型从 `haidass-model-v1` Cache Storage 恢复，`textarea` 可用，发送 `1+1` 正常回复 `等于2。`，零 console error。
- 线上部署后新增带 query 复测（避免 CDN 缓存旧 `index.html`），确认 SW 控制页面、manifest 可读取。


## Timeline

- time: 2026-12-29T12:15:16
  kind: decision
  summary: "Created this page: PWA 可安装与离线应用壳"
  source: "2026-12-29 支持PWA"
  affects: [pwa-offline-shell]

- time: 2026-12-29T12:15:16
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [pwa-offline-shell]
