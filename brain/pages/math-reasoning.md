---
id: math-reasoning
title: "数学与规则推理：第一性原理"
category: decision
status: active
tags: [reasoning, calculator, routing, jev]
created: "2026-12-30T09:40:57"
updated: "2026-12-30T21:56:36"
---

<!-- compiled_truth -->
## 结论

- 不用字符/正则/关键词/句式匹配处理数学、规则推理、路由或校验；决策由本地 BGE 语义原型模型完成。
- `frontend/src/lib/calculator.ts` 使用正式 lexer + 递归下降数值 parser + 单变量多项式 parser/linear-quadratic solver；不做 word problem、单位、统计、真假话、公式启发式。
- Jev 原型 `DECISION_PROTOTYPE_TEXTS` 增加通用符号/自然算术例子（如 `3+5=?`、`2的5次方` 类），并用本地 BGE base 中英文模型重新生成 `DECISION_VECTORS`；`1+1=？` 与 `2的23次方是多少` 均判 `calc`，不靠主机侧强制改路由。
- Jev 语义路由 `calc` 且本地 parser 成功时直接以 `localAnswer` 可见回复，不调用慢速/主模型；解析不了的 `calc` 请求走小型计算模型 + Lua 沙箱，在快答/完整生成前完成并把结果作为 verified fact 注入；`code_calc` 小模型路径保留。
- `answer` / `verify` 原型包含正确/错误算术示例；`verify` 还保留基于已验证事实的数值矛盾检查；语义裁决与校验均由模型分数和已注入事实驱动，不使用正则/关键词兜底。
- Jev 升级 BGE base 后，路由阈值从 0.68 校准为 0.57（`frontend/src/lib/decision.ts`），仍由模型分数仲裁，不引入规则匹配。

## 验证证据

- Node/Vite SSR + 本地 BGE 实测：`1+1=？`→`calc`、`2的23次方是多少`→`calc`、`你好呀`→`chat`；本地求值 `1+1=？`→2。
- Node/Vite SSR 实测：`2的23次方是多少` + `2的23次方是56。` 被 `judgeAnswer` 返回 `revise / accepted=false`；带计算事实时 `verifyAnswer` 返回 `correct=false / incorrect`，正确答案 `8388608` 返回通过；`1+1=？` 的 `1+1=3` 被拒、`1+1=2` 通过。


## Timeline

- time: 2026-12-30T09:40:57
  kind: decision
  summary: "Created this page: 数学与规则推理：第一性原理"
  source: "2026-12-30 数学重写与验证"
  affects: [math-reasoning]

- time: 2026-12-30T09:40:57
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: "2026-12-30 数学重写"
  affects: [math-reasoning]

- time: 2026-12-30T09:40:57
  kind: decision
  summary: "重写 calculator 为正式 parser/求解器，calc 路由本地结果直答，调整 base 路由阈值"
  source: "2026-12-30 数学重写"
  affects: [math-reasoning]

- time: 2026-12-30T09:44:14
  kind: note
  summary: "后续计划：加入逻辑推理专家；仍遵循第一性原理，不用正则/关键词规则，无法覆盖时回退主模型"
  source: "2026-12-30 用户后续要求"
  affects: [math-reasoning]

- time: 2026-12-30T14:43:38
  kind: decision
  summary: calibrate JEV math prototypes and route unparsed calc through small calc model
  source: "2026-12-30 计算路由与校验修复"
  affects: [math-reasoning]

- time: 2026-12-30T14:43:38
  kind: reversal
  summary: "反转旧结论：calc 解析失败不再回退主模型猜测，而走小型计算模型+Lua 沙箱；JEV 算术原型重新校准并生成 BGE 向量"
  source: "2026-12-30 计算路由与校验修复"
  affects: [math-reasoning, frontend-webgpu-duplex]

- time: 2026-12-30T14:55:31
  kind: decision
  summary: fix example wording
  source: typo fix
  affects: [math-reasoning]

- time: 2026-12-30T21:56:36
  kind: decision
  summary: "中文幂表达（2的23次方/平方/立方）纳入本地 calculator normalizeMath；calc 路由固定 full_direct，本地结果直接输出，计算模型 verified fact 后设 calcGrounded 跳过 quick 草稿只生成一轮，code_calc 不再被强制 quick_then_full。"
  source: "frontend/src/lib/calculator.ts, frontend/src/lib/decision.ts, frontend/src/store/useChatStore.ts"
  affects: [math-reasoning, frontend-webgpu-duplex]
