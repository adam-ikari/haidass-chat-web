/**
 * Safe local calculation: a recursive-descent expression evaluator (no eval /
 * no Function constructor), small word-problem extraction, and a physics
 * formula table. Results are passed to the chat model as hidden facts.
 */

export interface CalculationResult {
  kind: 'expression' | 'word' | 'physics'
  expression: string
  formula?: string
  result: string
  unit?: string
  fact: string
}

class CalcError extends Error {}

const FUNCTIONS: Record<string, { fn: (...args: number[]) => number; arity: number | 'variadic' }> = {
  sin: { fn: Math.sin, arity: 1 },
  cos: { fn: Math.cos, arity: 1 },
  tan: { fn: Math.tan, arity: 1 },
  asin: { fn: Math.asin, arity: 1 },
  acos: { fn: Math.acos, arity: 1 },
  atan: { fn: Math.atan, arity: 1 },
  atan2: { fn: Math.atan2, arity: 2 },
  sinh: { fn: Math.sinh, arity: 1 },
  cosh: { fn: Math.cosh, arity: 1 },
  tanh: { fn: Math.tanh, arity: 1 },
  sqrt: { fn: Math.sqrt, arity: 1 },
  cbrt: { fn: Math.cbrt, arity: 1 },
  abs: { fn: Math.abs, arity: 1 },
  exp: { fn: Math.exp, arity: 1 },
  ln: { fn: Math.log, arity: 1 },
  log: { fn: Math.log, arity: 1 },
  log2: { fn: Math.log2, arity: 1 },
  log10: { fn: Math.log10, arity: 1 },
  floor: { fn: Math.floor, arity: 1 },
  ceil: { fn: Math.ceil, arity: 1 },
  round: { fn: Math.round, arity: 1 },
  trunc: { fn: Math.trunc, arity: 1 },
  sign: { fn: Math.sign, arity: 1 },
  min: { fn: Math.min, arity: 'variadic' },
  max: { fn: Math.max, arity: 'variadic' },
  pow: { fn: Math.pow, arity: 2 },
  hypot: { fn: Math.hypot, arity: 'variadic' },
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  π: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  c: 299792458,
  g: 9.8,
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'end' }

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < input.length) {
    const ch = input[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(i))
      if (!m) throw new CalcError('bad number')
      const value = Number(m[0])
      if (!Number.isFinite(value)) throw new CalcError('number overflow')
      tokens.push({ type: 'num', value })
      i += m[0].length
      continue
    }
    if (/[A-Za-zπρλΔ_]/.test(ch)) {
      const m = /^[A-Za-zπρλΔ_][A-Za-z0-9_]*/.exec(input.slice(i))
      if (!m) throw new CalcError('bad identifier')
      tokens.push({ type: 'ident', value: m[0] })
      i += m[0].length
      continue
    }
    if (input.startsWith('**', i)) {
      tokens.push({ type: 'op', value: '^' })
      i += 2
      continue
    }
    if ('+-*/%^!(),'.includes(ch)) {
      tokens.push({ type: 'op', value: ch })
      i++
      continue
    }
    throw new CalcError(`unexpected ${ch}`)
  }
  tokens.push({ type: 'end' })
  return tokens
}

class Parser {
  private pos = 0
  private depth = 0
  private readonly tokens: Token[]
  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  private peek(): Token {
    return this.tokens[this.pos]
  }

  private eat(value?: string): Token {
    const t = this.peek()
    if (value && !(t.type === 'op' && t.value === value)) throw new CalcError('unexpected token')
    this.pos++
    return t
  }

  private parsePrimary(): number {
    if (++this.depth > 80) throw new CalcError('expression too deep')
    try {
      const t = this.peek()
      if (t.type === 'num') {
        this.pos++
        return t.value
      }
      if (t.type === 'op' && t.value === '(') {
        this.pos++
        const v = parseAddSub(this)
        this.eat(')')
        return v
      }
      if (t.type === 'ident') {
        this.pos++
        const name = t.value
        const lower = name.toLowerCase()
        if (lower in FUNCTIONS) {
          const spec = FUNCTIONS[lower]
          let args: number[] = []
          if (this.peek().type === 'op' && (this.peek() as { value: string }).value === '(') {
            this.pos++
            if (!(this.peek().type === 'op' && (this.peek() as { value: string }).value === ')')) {
              args.push(parseAddSub(this))
              while (this.peek().type === 'op' && (this.peek() as { value: string }).value === ',') {
                this.pos++
                args.push(parseAddSub(this))
              }
            }
            this.eat(')')
          } else {
            args.push(parseUnary(this))
          }
          if (spec.arity === 'variadic') {
            if (!args.length) throw new CalcError('missing args')
          } else if (args.length !== spec.arity) {
            throw new CalcError('wrong arity')
          }
          const out = spec.fn(...args)
          if (!Number.isFinite(out)) throw new CalcError('undefined result')
          return out
        }
        if (lower in CONSTANTS) return CONSTANTS[lower]
        if (name in CONSTANTS) return CONSTANTS[name]
        throw new CalcError(`unknown ${name}`)
      }
      throw new CalcError('expected value')
    } finally {
      this.depth--
    }
  }

  parsePostfix(): number {
    let value = this.parsePrimary()
    for (;;) {
      const t = this.peek()
      if (t.type === 'op' && t.value === '!') {
        this.pos++
        if (!Number.isInteger(value) || value < 0 || value > 170) throw new CalcError('bad factorial')
        let out = 1
        for (let k = 2; k <= value; k++) out *= k
        value = out
        continue
      }
      if (t.type === 'op' && t.value === '%') {
        this.pos++
        value /= 100
        continue
      }
      if (
        (t.type === 'num' || t.type === 'ident' || (t.type === 'op' && t.value === '(')) &&
        this.pos > 0
      ) {
        // implicit multiplication: 2pi, 3(4+1), 2sqrt(9)
        const next = this.parsePostfix()
        value *= next
        continue
      }
      break
    }
    return value
  }
}

function parseUnary(p: Parser): number {
  const t = p['peek']()
  if (t.type === 'op' && t.value === '+') {
    p['eat']('+')
    return parseUnary(p)
  }
  if (t.type === 'op' && t.value === '-') {
    p['eat']('-')
    return -parseUnary(p)
  }
  return p['parsePostfix']()
}

function parsePower(p: Parser): number {
  const base = parseUnary(p)
  const t = p['peek']()
  if (t.type === 'op' && t.value === '^') {
    p['eat']('^')
    const exp = parsePower(p)
    const out = Math.pow(base, exp)
    if (!Number.isFinite(out)) throw new CalcError('undefined power')
    return out
  }
  return base
}

function parseMulDiv(p: Parser): number {
  let value = parsePower(p)
  for (;;) {
    const t = p['peek']()
    if (t.type !== 'op' || !['*', '/', '%'].includes(t.value)) break
    p['eat']()
    const rhs = parsePower(p)
    if (t.value === '*') value *= rhs
    else if (t.value === '/') {
      if (rhs === 0) throw new CalcError('division by zero')
      value /= rhs
    } else {
      if (rhs === 0) throw new CalcError('division by zero')
      value %= rhs
    }
    if (!Number.isFinite(value)) throw new CalcError('undefined result')
  }
  return value
}

function parseAddSub(p: Parser): number {
  let value = parseMulDiv(p)
  for (;;) {
    const t = p['peek']()
    if (t.type !== 'op' || !['+', '-'].includes(t.value)) break
    p['eat']()
    const rhs = parseMulDiv(p)
    value = t.value === '+' ? value + rhs : value - rhs
    if (!Number.isFinite(value)) throw new CalcError('undefined result')
  }
  return value
}

/** Evaluate a pure math expression without eval/new Function. */
export function evaluateExpression(expression: string): number {
  const cleaned = normalizeMath(expression)
  if (!cleaned || cleaned.length > 300) throw new CalcError('empty or too long')
  const parser = new Parser(tokenize(cleaned))
  const value = parseAddSub(parser)
  if (parser['peek']().type !== 'end') throw new CalcError('trailing tokens')
  if (!Number.isFinite(value)) throw new CalcError('not finite')
  return value
}

export function normalizeMath(input: string): string {
  let s = input
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/＋/g, '+')
    .replace(/－/g, '-')
    .replace(/[−–—]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/π/g, 'pi')
    .replace(/ρ/g, 'rho')
    .replace(/λ/g, 'lambda')
    .replace(/Δ/g, 'd')
  // Chinese phrase forms
  s = s
    .replace(/(\d+(?:\.\d+)?)\s*的\s*(\d+(?:\.\d+)?)\s*次方/g, '$1^($2)')
    .replace(/(\d+(?:\.\d+)?)\s*的\s*平方/g, '$1^2')
    .replace(/(\d+(?:\.\d+)?)\s*的\s*立方/g, '$1^3')
    .replace(/平方根|根号/g, 'sqrt')
    .replace(/立方根/g, 'cbrt')
    .replace(/百分比|百分之/g, '%')
    .replace(/乘以|乘/g, '*')
    .replace(/除以/g, '/')
    .replace(/加上|加/g, '+')
    .replace(/减去|减/g, '-')
    .replace(/次方/g, '^')
    .replace(/度/g, '°')
    .replace(/(\d+(?:\.\d+)?)\s*°/g, '($1*pi/180)')
    .replace(/sqrt\s+(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/\b(sin|cos|tan|asin|acos|atan|ln|log|abs|exp)\s+(\d+(?:\.\d+)?)/g, '$1($2)')
    .replace(/\s+/g, ' ')
    .trim()
  return s
}

function cleanNumber(n: number): string {
  if (!Number.isFinite(n)) return ''
  if (Math.abs(n) < 1e-12) return '0'
  const rounded = Number(n.toPrecision(12))
  const abs = Math.abs(rounded)
  if (abs >= 1e12 || abs < 1e-7) return rounded.toExponential(8).replace(/\.?0+e/, 'e')
  return String(rounded)
}

function factLine(expression: string, result: string, formula?: string): string {
  return formula
    ? `${formula}；代入计算：${expression} = ${result}`
    : `${expression} = ${result}`
}

function makeResult(
  kind: CalculationResult['kind'],
  expression: string,
  value: number,
  unit?: string,
  formula?: string,
): CalculationResult {
  const num = cleanNumber(value)
  if (!num) throw new CalcError('not finite')
  const result = unit ? `${num} ${unit}` : num
  return {
    kind,
    expression,
    formula,
    result,
    unit,
    fact: factLine(expression, result, formula),
  }
}

function extractDirectExpression(text: string): string | null {
  const normalized = normalizeMath(text)
  // Strip common command prefixes.
  let body = normalized
    .replace(/^(?:请|帮我|帮忙|麻烦|能不能|可以)?\s*(?:计算|算一下|算一算|算算|求|算出|告诉我|calculate|compute|evaluate|solve|what is|what's)\s*/i, '')
    .replace(/(?:等于多少|等于几|是多少|等于|结果是多少|结果|多少|等于几|how much is|how much|what is|what's)?\s*[?？。!！]*$/i, '')
    .trim()
  body = body.replace(/[?？。!！]/g, '').trim()
  if (!body || body.length > 240) return null
  const candidates = new Set<string>([body])
  // ASCII math runs inside mixed-language text
  const runs = body.match(/[0-9A-Za-z_πρλΔ.+\-*/^%!(),\s]+/g) ?? []
  for (const run of runs) {
    const trimmed = run.trim()
    if (trimmed && trimmed.length <= 200 && /\d/.test(trimmed)) {
      candidates.add(trimmed)
      candidates.add(trimmed.replace(/[,\s]+$/g, ''))
    }
  }
  for (const cand of candidates) {
    const c = cand
      .replace(/(?:等于多少|等于几|是多少|等于|结果|多少)$/u, '')
      .replace(/^[\s,]+|[\s,]+$/g, '')
      .trim()
    if (!c || c.length > 200) continue
    if (!/\d/.test(c)) continue
    if (!/[+\-*/^%!(]|sqrt|cbrt|sin|cos|tan|log|ln|abs|min|max|pi|π/i.test(c)) continue
    if (/[A-Za-z]{3,}/.test(c.replace(/\b(?:sqrt|cbrt|sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|abs|exp|ln|log2|log10|log|floor|ceil|round|trunc|sign|min|max|pow|hypot|pi|tau)\b/gi, '').replace(/\b(?:pi|e)\b/gi, ''))) {
      // unknown word letters remain; still try expression evaluator below
    }
    try {
      const value = evaluateExpression(c)
      return `${c}\u0000${value}`
    } catch {
      // try next candidate
    }
  }
  return null
}

function extractWordProblem(text: string): { expression: string; value: number; unit?: string } | null {
  const t = text.replace(/,/g, '')
  // change: qty items at unit price, paid with bill
  const enChange =
    /(\d+(?:\.\d+)?)\s+[^,.;?]{1,40}?\bat\s+\$?\s*(\d+(?:\.\d+)?)\s*(?:dollars?|USD|\$)?\s*(?:each)?[^.;?]{0,80}?(?:paid|pay|with)[^.;?\d]{0,30}\$?\s*(\d+(?:\.\d+)?)/i.exec(
      t,
    )
  if (enChange && /change|left|remain|change|how much/i.test(t)) {
    const qty = Number(enChange[1])
    const price = Number(enChange[2])
    const paid = Number(enChange[3])
    return { expression: `${paid} - ${qty} * ${price}`, value: paid - qty * price, unit: 'dollars' }
  }
  // bought N items at unit price (no change)
  const enEach = /(\d+(?:\.\d+)?)\s+[^,.;?]{1,40}?\bat\s+\$?\s*(\d+(?:\.\d+)?)\s*(?:dollars?|USD|\$)?\s*each/i.exec(t)
  if (enEach) {
    const qty = Number(enEach[1])
    const price = Number(enEach[2])
    return { expression: `${qty} * ${price}`, value: qty * price, unit: 'dollars' }
  }
  // Chinese: 带了 X 元 ... 花掉/用了 Y 元 ... 还剩/找零
  const zhRemain = /(?:带了?|有|拿了?|付了?|给)[^。！？\d]{0,12}(\d+(?:\.\d+)?)\s*(元|块|美元|块钱)?[^。！？]{0,40}?(?:花掉?|花了|用了?|买[^。！？\d]{0,12})\s*(\d+(?:\.\d+)?)\s*(元|块|美元|块钱)?[^。！？]{0,30}?(?:还剩|剩下|剩|找回|找零)/.exec(
    t,
  )
  if (zhRemain) {
    const a = Number(zhRemain[1])
    const b = Number(zhRemain[3])
    const unit = zhRemain[4] || zhRemain[2] || '元'
    return { expression: `${a} - ${b}`, value: a - b, unit }
  }
  // Chinese: N 个/张/... 每 A 元, paid B, change/left
  const zhQty = /(\d+(?:\.\d+)?)\s*(?:个|张|件|本|份|杯|瓶|人|次|条|只|辆)[^。！？\d]{0,12}?(\d+(?:\.\d+)?)\s*(元|块|美元)/.exec(t)
  if (zhQty) {
    const qty = Number(zhQty[1])
    const price = Number(zhQty[2])
    const unit = zhQty[3] || '元'
    const paidMatch = /(?:付了?|给了?|拿了?|付给|with)[^。！？\d]{0,10}(\d+(?:\.\d+)?)\s*(?:元|块|美元)/.exec(t)
    if (paidMatch && /(?:还剩|剩下|剩|找回|找零|多少)/.test(t)) {
      const paid = Number(paidMatch[1])
      return { expression: `${paid} - ${qty} * ${price}`, value: paid - qty * price, unit }
    }
    if (/(?:一共|总共|共|多少|花)/.test(t)) {
      return { expression: `${qty} * ${price}`, value: qty * price, unit }
    }
  }
  // percentages: 20% of 150 / 150 的 20%
  const pctOf = /(\d+(?:\.\d+)?)\s*%\s*(?:of|的)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*的\s*(\d+(?:\.\d+)?)\s*%/.exec(t)
  if (pctOf && /(?:多少|what|结果|calculate|how much)/i.test(t)) {
    const p = Number(pctOf[1] ?? pctOf[4])
    const n = Number(pctOf[2] ?? pctOf[3])
    return { expression: `${n} * ${p} / 100`, value: (n * p) / 100 }
  }
  return null
}

const PHYSICS_VARS: Record<string, { zh: string[]; unit: string; units?: string[] }> = {
  F: { zh: ['力', '受力', '合力', '拉力', '推力'], unit: 'N' },
  m: { zh: ['质量'], unit: 'kg' },
  a: { zh: ['加速度'], unit: 'm/s²' },
  v: { zh: ['速度', '速率'], unit: 'm/s' },
  s: { zh: ['路程', '距离', '位移'], unit: 'm' },
  t: { zh: ['时间'], unit: 's' },
  W: { zh: ['功'], unit: 'J' },
  P: { zh: ['功率'], unit: 'W' },
  U: { zh: ['电压'], unit: 'V' },
  I: { zh: ['电流'], unit: 'A' },
  R: { zh: ['电阻'], unit: 'Ω' },
  p: { zh: ['压强'], unit: 'Pa' },
  S: { zh: ['面积', '受力面积'], unit: 'm²' },
  rho: { zh: ['密度'], unit: 'kg/m³' },
  V: { zh: ['体积'], unit: 'm³' },
  Ek: { zh: ['动能'], unit: 'J' },
  Ep: { zh: ['重力势能', '势能'], unit: 'J' },
  Q: { zh: ['热量', '电荷量'], unit: 'J' },
  c: { zh: ['比热容', '光速'], unit: '' },
  E: { zh: ['能量', '能量值'], unit: 'J' },
  lambda: { zh: ['波长'], unit: 'm' },
  f: { zh: ['频率'], unit: 'Hz' },
  q: { zh: ['电荷量', '电量'], unit: 'C' },
}

interface PhysicsRelation {
  target: string
  expr: string
  formula: string
  unit: string
  needs: string[]
  constants?: Record<string, number>
}

const PHYSICS: PhysicsRelation[] = [
  { target: 'F', expr: 'm*a', formula: 'F = m * a', unit: 'N', needs: ['m', 'a'] },
  { target: 'm', expr: 'F/a', formula: 'm = F / a', unit: 'kg', needs: ['F', 'a'] },
  { target: 'a', expr: 'F/m', formula: 'a = F / m', unit: 'm/s²', needs: ['F', 'm'] },
  { target: 'v', expr: 's/t', formula: 'v = s / t', unit: 'm/s', needs: ['s', 't'] },
  { target: 's', expr: 'v*t', formula: 's = v * t', unit: 'm', needs: ['v', 't'] },
  { target: 't', expr: 's/v', formula: 't = s / v', unit: 's', needs: ['s', 'v'] },
  { target: 'W', expr: 'F*s', formula: 'W = F * s', unit: 'J', needs: ['F', 's'] },
  { target: 'F', expr: 'W/s', formula: 'F = W / s', unit: 'N', needs: ['W', 's'] },
  { target: 's', expr: 'W/F', formula: 's = W / F', unit: 'm', needs: ['W', 'F'] },
  { target: 'P', expr: 'W/t', formula: 'P = W / t', unit: 'W', needs: ['W', 't'] },
  { target: 'W', expr: 'P*t', formula: 'W = P * t', unit: 'J', needs: ['P', 't'] },
  { target: 't', expr: 'W/P', formula: 't = W / P', unit: 's', needs: ['W', 'P'] },
  { target: 'P', expr: 'U*I', formula: 'P = U * I', unit: 'W', needs: ['U', 'I'] },
  { target: 'U', expr: 'P/I', formula: 'U = P / I', unit: 'V', needs: ['P', 'I'] },
  { target: 'I', expr: 'P/U', formula: 'I = P / U', unit: 'A', needs: ['P', 'U'] },
  { target: 'U', expr: 'I*R', formula: 'U = I * R', unit: 'V', needs: ['I', 'R'] },
  { target: 'I', expr: 'U/R', formula: 'I = U / R', unit: 'A', needs: ['U', 'R'] },
  { target: 'R', expr: 'U/I', formula: 'R = U / I', unit: 'Ω', needs: ['U', 'I'] },
  { target: 'p', expr: 'F/S', formula: 'p = F / S', unit: 'Pa', needs: ['F', 'S'] },
  { target: 'F', expr: 'p*S', formula: 'F = p * S', unit: 'N', needs: ['p', 'S'] },
  { target: 'S', expr: 'F/p', formula: 'S = F / p', unit: 'm²', needs: ['F', 'p'] },
  { target: 'rho', expr: 'm/V', formula: 'rho = m / V', unit: 'kg/m³', needs: ['m', 'V'] },
  { target: 'm', expr: 'rho*V', formula: 'm = rho * V', unit: 'kg', needs: ['rho', 'V'] },
  { target: 'V', expr: 'm/rho', formula: 'V = m / rho', unit: 'm³', needs: ['m', 'rho'] },
  { target: 'Ek', expr: '0.5*m*v^2', formula: 'Ek = 0.5 * m * v^2', unit: 'J', needs: ['m', 'v'] },
  { target: 'Ep', expr: 'm*9.8*h', formula: 'Ep = m * g * h (g = 9.8)', unit: 'J', needs: ['m', 'h'] },
  { target: 'Q', expr: 'c*m*dT', formula: 'Q = c * m * dT', unit: 'J', needs: ['c', 'm', 'dT'] },
  { target: 'Q', expr: 'I*t', formula: 'Q = I * t', unit: 'C', needs: ['I', 't'] },
  { target: 'E', expr: 'm*c^2', formula: 'E = m * c^2', unit: 'J', needs: ['m'] },
  { target: 'v', expr: 'lambda*f', formula: 'v = lambda * f', unit: 'm/s', needs: ['lambda', 'f'] },
]

function parseAssignments(text: string): { values: Record<string, number>; units: Record<string, string> } {
  const values: Record<string, number> = {}
  const units: Record<string, string> = {}
  const t = text
    .replace(/，/g, ',')
    .replace(/＝/g, '=')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
  // Chinese names followed by a number, optional unit
  for (const [sym, meta] of Object.entries(PHYSICS_VARS)) {
    for (const zh of meta.zh) {
      const re = new RegExp(
        `${zh}\\s*(?:为|是|有|=|:|：)?\\s*(-?\\d+(?:\\.\\d+)?)\\s*([A-Za-zµμΩ²³°/^0-9.*-]*)`,
      )
      const m = re.exec(t)
      if (m) {
        values[sym] = Number(m[1])
        if (m[2]) units[sym] = m[2]
        break
      }
    }
  }
  // Explicit symbol assignments: m=2, a = 3 m/s² (avoid c in m*c^2 etc)
  const re = /(?:^|[^A-Za-z0-9_])(rho|[A-Za-z][A-Za-z0-9]?|dT)\s*(?:=|:|：|为|是)\s*(-?\d+(?:\.\d+)?)\s*([A-Za-zµμΩ²³°/^0-9.*-]*)/g
  for (const m of t.matchAll(re)) {
    const sym = m[1] === 'ρ' ? 'rho' : m[1]
    if (!(sym in PHYSICS_VARS) && sym !== 'dT' && sym !== 'h') continue
    values[sym] = Number(m[2])
    if (m[3]) units[sym] = m[3]
  }
  // bare values with units: 2kg, 3m/s^2, 5N
  for (const [sym, meta] of Object.entries(PHYSICS_VARS)) {
    if (sym in values) continue
    const candidates = [meta.unit, ...(meta.units ?? [])].filter(Boolean)
    for (const u of candidates) {
      const esc = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\^2/g, '[²^]?2?')
      const m = new RegExp(`(-?\\d+(?:\\.\\d+)?)\\s*${esc}`).exec(t)
      if (m) {
        values[sym] = Number(m[1])
        units[sym] = u
        break
      }
    }
  }
  // h alias for height used in Ep
  const hm = /(?:高度|高|h)\s*(?:为|是|=|:|：)?\s*(-?\d+(?:\.\d+)?)\s*([A-Za-zµμΩ²³°/^0-9.*-]*)/.exec(t)
  if (hm) {
    values.h = Number(hm[1])
    if (hm[2]) units.h = hm[2]
  }
  const dTm = /(?:温度变化|温差|温升|ΔT|dT)\s*(?:为|是|=|:|：)?\s*(-?\d+(?:\.\d+)?)\s*([A-Za-zµμΩ²³°/^0-9.*-]*)/.exec(text)
  if (dTm) {
    values.dT = Number(dTm[1])
    if (dTm[2]) units.dT = dTm[2]
  }
  return { values, units }
}

function detectPhysicsTarget(text: string): string | null {
  const t = text.replace(/，/g, ',')
  // explicit request phrases: 求 F / 求力 / 力是多少
  const req = t.match(/(?:求|计算|算|算出|求一下|等于|是多少|多大|多大?的?)\s*(?:一下)?\s*([A-Za-zρλ][A-Za-z0-9]?|[\u4e00-\u9fff]{1,4})/)
  if (req) {
    const token = req[1]
    if (token in PHYSICS_VARS) return token
    for (const [sym, meta] of Object.entries(PHYSICS_VARS)) {
      if (meta.zh.some((zh) => token.includes(zh) || zh.includes(token))) return sym
    }
  }
  for (const [sym, meta] of Object.entries(PHYSICS_VARS)) {
    if (meta.zh.some((zh) => new RegExp(`${zh}\\s*(?:是多少|等于多少|多大|为多少|\\?)`).test(t))) return sym
  }
  // target written as left side of an equation e.g. F=ma
  const lhs = t.match(/\b(rho|[A-Za-z][A-Za-z0-9]?)\s*=\s*[A-Za-z0-9]+(?:\s*[*^/]\s*[A-Za-z0-9]+)+/)
  if (lhs && (lhs[1] in PHYSICS_VARS || PHYSICS.some((r) => r.target === lhs[1]))) return lhs[1]
  return null
}

function extractPhysics(text: string): CalculationResult | null {
  const { values, units } = parseAssignments(text)
  const knownKeys = Object.keys(values).filter((k) => Number.isFinite(values[k]))
  if (knownKeys.length === 0) return null
  const target = detectPhysicsTarget(text)
  let candidates = PHYSICS.filter((r) => r.needs.length > 0)
  if (target) {
    candidates = candidates.filter((r) => r.target === target)
  }
  // rank by how many needed vars are present (target must not already be assigned as unknown target unless requested)
  const scored = candidates
    .map((r) => ({ r, have: r.needs.filter((n) => n in values).length }))
    .filter((x) => x.have === x.r.needs.length)
    .sort((a, b) => b.have - a.have)
  if (!scored.length) return null
  const best = scored[0].r
  // avoid calculating the same already-known target unless explicitly requested
  if (!target && best.target in values) {
    const alt = scored.find((x) => !(x.r.target in values))
    if (alt) return evaluateRelation(alt.r, values, units, text)
    return null
  }
  // avoid choosing unrelated relation when physics keywords absent
  const hasPhysicsWord = /(物理|速度|路程|距离|位移|时间|质量|加速度|力|功|功率|电压|电流|电阻|压强|面积|密度|体积|动能|势能|热量|比热容|能量|波长|频率|电荷量|电量|[A-Za-z]\s*=|kg|m\/s|N\b|J\b|W\b|V\b|A\b|Ω|Pa\b|Hz\b)/i.test(text)
  if (!hasPhysicsWord && knownKeys.length < 2) return null
  return evaluateRelation(best, values, units, text)
}

function evaluateRelation(
  r: PhysicsRelation,
  values: Record<string, number>,
  units: Record<string, string>,
  _text: string,
): CalculationResult | null {
  let expr = r.expr
  const parts: string[] = []
  for (const v of r.needs) {
    const val = values[v]
    if (!Number.isFinite(val)) return null
    const unit = units[v] || (v === 'rho' ? 'kg/m³' : PHYSICS_VARS[v]?.unit || '')
    parts.push(`${v} = ${cleanNumber(val)}${unit ? ` ${unit}` : ''}`)
    expr = expr.replace(new RegExp(`\\b${v}\\b`, 'g'), `(${val})`)
  }
  // constants in formulas
  expr = expr.replace(/\b(g|c)\b/g, (m) => `(${m === 'g' ? 9.8 : 299792458})`)
  const value = evaluateExpression(expr)
  const unit = r.unit
  const formula = r.formula.replace(/rho/g, 'ρ').replace(/lambda/g, 'λ').replace(/\s+/g, ' ')
  const expression = `${parts.join(', ')} → ${formula}`
  const result = makeResult('physics', expr, value, unit, formula)
  const inputs = r.needs
    .map((v) => `${v} = ${cleanNumber(values[v])}${units[v] || (v === 'rho' ? 'kg/m³' : PHYSICS_VARS[v]?.unit || '') ? ` ${units[v] || (v === 'rho' ? 'kg/m³' : PHYSICS_VARS[v]?.unit || '')}` : ''}`)
    .join('，')
  return {
    ...result,
    expression,
    fact: `公式 ${formula}；已知 ${inputs}；求得 ${r.target} = ${cleanNumber(value)}${unit ? ` ${unit}` : ''}`,
  }
}

/** Evaluate a calculation request locally. Returns null if no supported calculation is found. */
export function evaluateMathRequest(text: string): CalculationResult | null {
  if (!text.trim()) return null
  const word = extractWordProblem(text)
  if (word) {
    try {
      return makeResult('word', word.expression, word.value, word.unit)
    } catch {
      // continue
    }
  }
  const physics = extractPhysics(text)
  if (physics) return physics
  const direct = extractDirectExpression(text)
  if (direct) {
    const [expr, raw] = direct.split('\u0000')
    const value = Number(raw)
    if (Number.isFinite(value)) {
      return makeResult('expression', expr, value)
    }
  }
  return null
}

/** Hidden system block carrying a verified local calculation fact. */
export function buildCalculationBlock(result: CalculationResult): string {
  return result.fact
}
