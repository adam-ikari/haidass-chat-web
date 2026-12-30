---
id: math-reasoning
title: "数学与规则推理：第一性原理"
category: decision
status: active
tags: [reasoning, calculator, routing, jev]
created: "2026-12-30T09:40:57"
updated: "2026-12-30T09:44:14"
---

<!-- compiled_truth -->
## 结论

- 不用字符/正则匹配关键词或句式处理数学、规则推理和自然语言理解。
- `frontend/src/lib/calculator.ts` 使用正式 lexer + 递归下降数值 parser + 单变量多项式 parser/linear-quadratic solver；不做 word problem、单位、统计、真假话、物理公式启发式。
- 支持算术、幂、阶乘、括号、隐函数乘法、函数、常量、一元负号、取模，以及一元一次/二次方程。
- 解析覆盖不了的请求回退主模型；禁止恢复旧的正则分支或 `reasoning.ts` 启发式。
- Jev 语义路由 `calc` 且本地 parser 成功时，`useChatStore` 直接以 `localAnswer` 作为可见回复，不再调用慢速/主模型生成，避免模型忽略计算结果答错；`code_calc` 小模型路径保留。
- Jev 升级 BGE base 后，路由阈值从 0.68 校准为 0.57（`frontend/src/lib/decision.ts`），仍由模型分数仲裁，不引入规则匹配。

## 验证证据

- Node（strip-types）实测：`计算 (5+7)*3`→36，`what is 68-19`→49，`解方程 2x+3=7`→x=2，`x^2-5x+6=0`→x=2 or 3，`sqrt(144)+2^3`→20，`-2^2`→-4，`2^3^2`→512，`10 % 3`→1，`5!`→120。
- 非覆盖自然语言返回 null 回退主模型：`1,2,3,4的平均数`、`3km等于多少米`、`甲乙丙谁说谎`、`3乘5`。
- 浏览器实测（新 bundle）：聊天输入上述三组直接显示 36、x=2、x=2 or 3；用时约 0.2s。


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
