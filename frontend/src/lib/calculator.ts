/**
 * Safe local calculation: formal lexer/parser for numeric expressions and
 * linear/quadratic equations, plus parser-driven span extraction. No regex
 * keyword matching, no eval / Function constructor.
 */

export interface CalculationResult {
  kind: 'expression' | 'equation'
  expression: string
  result: string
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
}

type Token =
  | { type: 'num'; value: number; start: number; end: number }
  | { type: 'ident'; value: string; start: number; end: number }
  | { type: 'op'; value: string; start: number; end: number }

const OPERATORS = '+-*/%^!(),='

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

function isAsciiLetter(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
}

function isIdentStart(ch: string): boolean {
  return isAsciiLetter(ch) || ch === '_' || ch === 'π' || ch === 'ρ' || ch === 'λ' || ch === 'Δ'
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch)
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r'
}

/** Normalize only symbols/full-width forms; no natural-language keyword mapping. */
export function normalizeMath(input: string): string {
  let out = ''
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0xff10 && code <= 0xff19) {
      out += String.fromCodePoint(code - 0xfee0)
    } else if (ch === '＋' || ch === '﹢') out += '+'
    else if (ch === '－' || ch === '−' || ch === '–' || ch === '—' || ch === '﹣') out += '-'
    else if (ch === '×' || ch === '＊') out += '*'
    else if (ch === '÷' || ch === '／') out += '/'
    else if (ch === '（') out += '('
    else if (ch === '）') out += ')'
    else if (ch === '，' || ch === '、') out += ','
    else if (ch === '＝') out += '='
    else if (ch === '！') out += '!'
    else if (ch === '％') out += '%'
    else out += ch
  }
  // Chinese arithmetic phrasing: 2的23次方 / 3的平方 / 4的立方.
  return out
    .trim()
    .replace(/(\d+(?:\.\d+)?|\))\s*的\s*([0-9]+)\s*次方/g, '$1^$2')
    .replace(/(\d+(?:\.\d+)?|\))\s*的\s*平方/g, '$1^2')
    .replace(/(\d+(?:\.\d+)?|\))\s*的\s*立方/g, '$1^3')
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (isWhitespace(ch)) {
      i++
      continue
    }
    if (isDigit(ch) || (ch === '.' && i + 1 < source.length && isDigit(source[i + 1]))) {
      const start = i
      while (i < source.length && isDigit(source[i])) i++
      if (source[i] === '.') {
        i++
        while (i < source.length && isDigit(source[i])) i++
      }
      if (source[i] === 'e' || source[i] === 'E') {
        let j = i + 1
        if (source[j] === '+' || source[j] === '-') j++
        if (j < source.length && isDigit(source[j])) {
          i = j
          while (i < source.length && isDigit(source[i])) i++
        }
      }
      const value = Number(source.slice(start, i))
      if (!Number.isFinite(value)) throw new CalcError('number overflow')
      tokens.push({ type: 'num', value, start, end: i })
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      i++
      while (i < source.length && isIdentPart(source[i])) i++
      tokens.push({ type: 'ident', value: source.slice(start, i), start, end: i })
      continue
    }
    if (ch === '*' && source[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^', start: i, end: i + 2 })
      i += 2
      continue
    }
    if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, start: i, end: i + 1 })
      i++
      continue
    }
    throw new CalcError(`unexpected ${ch}`)
  }
  return tokens
}

class Parser {
  private pos = 0
  private depth = 0
  private readonly tokens: Token[]

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos]
  }

  private eatOp(value?: string): Token {
    const t = this.peek()
    if (!t || t.type !== 'op' || (value !== undefined && t.value !== value)) {
      throw new CalcError('unexpected token')
    }
    this.pos++
    return t
  }

  private atOp(...values: string[]): boolean {
    const t = this.peek()
    return !!t && t.type === 'op' && values.includes(t.value)
  }

  parse(): number {
    const value = this.parseAddSub()
    if (this.pos !== this.tokens.length) throw new CalcError('trailing tokens')
    return value
  }

  private parseAddSub(): number {
    let value = this.parseMulDiv()
    for (;;) {
      const t = this.peek()
      if (!t || t.type !== 'op' || (t.value !== '+' && t.value !== '-')) break
      this.pos++
      const rhs = this.parseMulDiv()
      value = t.value === '+' ? value + rhs : value - rhs
      if (!Number.isFinite(value)) throw new CalcError('undefined result')
    }
    return value
  }

  private startsPrimary(): boolean {
    const t = this.peek()
    if (!t) return false
    return t.type === 'num' || t.type === 'ident' || (t.type === 'op' && t.value === '(')
  }

  private parseMulDiv(): number {
    let value = this.parseUnary()
    for (;;) {
      let op: string | null = null
      if (this.atOp('*', '/', '%')) {
        const t = this.peek() as Token & { type: 'op' }
        op = t.value
        this.pos++
      } else if (this.startsPrimary()) {
        op = '*'
      } else {
        break
      }
      const rhs = this.parseUnary()
      if (op === '*') value *= rhs
      else if (op === '/') {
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

  private parseUnary(): number {
    if (this.atOp('+', '-')) {
      const t = this.peek() as Token & { type: 'op' }
      this.pos++
      const v = this.parseUnary()
      return t.value === '-' ? -v : v
    }
    return this.parsePower()
  }

  private parsePower(): number {
    const base = this.parsePostfix()
    if (this.atOp('^')) {
      this.pos++
      const exp = this.parseUnary()
      const out = Math.pow(base, exp)
      if (!Number.isFinite(out)) throw new CalcError('undefined power')
      return out
    }
    return base
  }

  private parsePostfix(): number {
    let value = this.parsePrimary()
    for (;;) {
      if (!this.atOp('!')) break
      this.pos++
      if (!Number.isInteger(value) || value < 0 || value > 170) throw new CalcError('bad factorial')
      let out = 1
      for (let k = 2; k <= value; k++) out *= k
      value = out
    }
    return value
  }

  private parsePrimary(): number {
    if (++this.depth > 80) throw new CalcError('expression too deep')
    try {
      const t = this.peek()
      if (!t) throw new CalcError('expected value')
      if (t.type === 'num') {
        this.pos++
        return t.value
      }
      if (t.type === 'ident') {
        this.pos++
        const lower = t.value.toLowerCase()
        if (lower in FUNCTIONS) {
          const spec = FUNCTIONS[lower]
          const args: number[] = []
          if (this.atOp('(')) {
            this.pos++
            if (!this.atOp(')')) {
              args.push(this.parseAddSub())
              while (this.atOp(',')) {
                this.pos++
                args.push(this.parseAddSub())
              }
            }
            this.eatOp(')')
          } else {
            args.push(this.parseUnary())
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
        if (t.value in CONSTANTS) return CONSTANTS[t.value]
        if (lower in CONSTANTS) return CONSTANTS[lower]
        throw new CalcError(`unknown ${t.value}`)
      }
      if (t.type === 'op' && t.value === '(') {
        this.pos++
        const v = this.parseAddSub()
        this.eatOp(')')
        return v
      }
      throw new CalcError('expected value')
    } finally {
      this.depth--
    }
  }
}

function evaluateTokens(tokens: Token[]): number {
  if (!tokens.length) throw new CalcError('empty expression')
  const parser = new Parser(tokens)
  return parser.parse()
}

/** Evaluate a pure math expression without eval/new Function. */
export function evaluateExpression(expression: string): number {
  const cleaned = normalizeMath(expression)
  if (!cleaned || cleaned.length > 300) throw new CalcError('empty or too long')
  return evaluateTokens(tokenize(cleaned))
}

function cleanNumber(n: number): string {
  if (!Number.isFinite(n)) return ''
  if (Math.abs(n) < 1e-12) return '0'
  const rounded = Number(n.toPrecision(12))
  const abs = Math.abs(rounded)
  if (abs >= 1e12 || abs < 1e-7) return rounded.toExponential(8)
  return String(rounded)
}

/** Polynomial of degree <= 2: coefficients [c0, c1, c2]. */
type Poly = [number, number, number]

function polyConst(v: number): Poly {
  return [v, 0, 0]
}

function polyAdd(a: Poly, b: Poly, sign = 1): Poly {
  return [a[0] + sign * b[0], a[1] + sign * b[1], a[2] + sign * b[2]]
}

function polyMul(a: Poly, b: Poly): Poly {
  const out: Poly = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3 - i; j++) out[i + j] += a[i] * b[j]
  }
  return out
}

function polyDegree(p: Poly): number {
  if (Math.abs(p[2]) > 1e-12) return 2
  if (Math.abs(p[1]) > 1e-12) return 1
  return 0
}

class PolyParser {
  private pos = 0
  private depth = 0
  private variable = ''
  private readonly tokens: Token[]

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos]
  }

  private atOp(...values: string[]): boolean {
    const t = this.peek()
    return !!t && t.type === 'op' && values.includes(t.value)
  }

  private eatOp(value?: string): void {
    const t = this.peek()
    if (!t || t.type !== 'op' || (value !== undefined && t.value !== value)) {
      throw new CalcError('unexpected token')
    }
    this.pos++
  }

  private startsPrimary(): boolean {
    const t = this.peek()
    if (!t) return false
    return t.type === 'num' || t.type === 'ident' || (t.type === 'op' && t.value === '(')
  }

  parse(): Poly {
    const value = this.parseAddSub()
    if (this.pos !== this.tokens.length) throw new CalcError('trailing tokens')
    return value
  }

  private parseAddSub(): Poly {
    let value = this.parseMulDiv()
    for (;;) {
      if (!this.atOp('+', '-')) break
      const t = this.peek() as Token & { type: 'op' }
      this.pos++
      const rhs = this.parseMulDiv()
      value = polyAdd(value, rhs, t.value === '+' ? 1 : -1)
    }
    return value
  }

  private parseMulDiv(): Poly {
    let value = this.parseUnary()
    for (;;) {
      let op: string | null = null
      if (this.atOp('*', '/')) {
        const t = this.peek() as Token & { type: 'op' }
        op = t.value
        this.pos++
      } else if (this.startsPrimary()) {
        op = '*'
      } else {
        break
      }
      const rhs = this.parseUnary()
      if (op === '*') {
        value = polyMul(value, rhs)
      } else {
        if (polyDegree(rhs) !== 0) throw new CalcError('variable divisor')
        if (Math.abs(rhs[0]) < 1e-12) throw new CalcError('division by zero')
        value = [value[0] / rhs[0], value[1] / rhs[0], value[2] / rhs[0]]
      }
    }
    return value
  }

  private parseUnary(): Poly {
    if (this.atOp('+', '-')) {
      const t = this.peek() as Token & { type: 'op' }
      this.pos++
      const v = this.parseUnary()
      return t.value === '-' ? polyAdd(polyConst(0), v) : v
    }
    return this.parsePower()
  }

  private parsePower(): Poly {
    const base = this.parsePostfix()
    if (!this.atOp('^')) return base
    this.pos++
    const exp = this.parseUnary()
    if (polyDegree(exp) !== 0) throw new CalcError('variable exponent')
    const n = exp[0]
    if (!Number.isInteger(n) || n < 0 || n > 2) throw new CalcError('unsupported power')
    if (n === 0) return polyConst(1)
    if (n === 1) return base
    if (polyDegree(base) !== 0) return polyMul(base, base)
    return polyConst(base[0] * base[0])
  }

  private parsePostfix(): Poly {
    return this.parsePrimary()
  }

  private parsePrimary(): Poly {
    if (++this.depth > 80) throw new CalcError('expression too deep')
    try {
      const t = this.peek()
      if (!t) throw new CalcError('expected value')
      if (t.type === 'num') {
        this.pos++
        return polyConst(t.value)
      }
      if (t.type === 'ident') {
        this.pos++
        const lower = t.value.toLowerCase()
        if (lower in CONSTANTS || t.value in CONSTANTS) {
          return polyConst(CONSTANTS[t.value] ?? CONSTANTS[lower])
        }
        if (lower in FUNCTIONS) throw new CalcError('function in equation')
        if (this.variable && this.variable !== t.value) throw new CalcError('multiple variables')
        this.variable = t.value
        return [0, 1, 0]
      }
      if (t.type === 'op' && t.value === '(') {
        this.pos++
        const v = this.parseAddSub()
        this.eatOp(')')
        return v
      }
      throw new CalcError('expected value')
    } finally {
      this.depth--
    }
  }
}

function solveEquationTokens(tokens: Token[], source: string): CalculationResult | null {
  const eq = tokens.findIndex((t) => t.type === 'op' && t.value === '=')
  if (eq <= 0 || eq >= tokens.length - 1) return null
  if (tokens.slice(eq + 1).some((t) => t.type === 'op' && t.value === '=')) return null
  const leftParser = new PolyParser(tokens.slice(0, eq))
  const left = leftParser.parse()
  const rightParser = new PolyParser(tokens.slice(eq + 1))
  const right = rightParser.parse()
  const combined = polyAdd(left, right, -1)
  const degree = polyDegree(combined)
  const exprText = source.slice(tokens[0].start, tokens[tokens.length - 1].end).trim()

  if (degree === 0) {
    const holds = Math.abs(combined[0]) < 1e-9
    const result = holds ? 'matching' : 'not matching'
    return {
      kind: 'equation',
      expression: exprText,
      result,
      fact: `formal equation check: ${exprText} -> ${holds ? 'true' : 'false'}`,
    }
  }
  if (degree === 1) {
    const x = -combined[0] / combined[1]
    const result = `x = ${cleanNumber(x)}`
    return {
      kind: 'equation',
      expression: exprText,
      result,
      fact: `${exprText} -> ${result}`,
    }
  }
  const a = combined[2]
  const b = combined[1]
  const c = combined[0]
  const disc = b * b - 4 * a * c
  if (disc < -1e-9) {
    return {
      kind: 'equation',
      expression: exprText,
      result: 'no real solution',
      fact: `${exprText} -> no real solution`,
    }
  }
  const sqrt = Math.sqrt(Math.max(0, disc))
  const root1 = (-b - sqrt) / (2 * a)
  const root2 = (-b + sqrt) / (2 * a)
  const roots = Math.abs(root2 - root1) < 1e-9 ? [root1] : [root1, root2].sort((x, y) => x - y)
  const result =
    roots.length === 1
      ? `x = ${cleanNumber(roots[0])}`
      : `x = ${cleanNumber(roots[0])} or ${cleanNumber(roots[1])}`
  return {
    kind: 'equation',
    expression: exprText,
    result,
    fact: `${exprText} -> ${result}`,
  }
}

function hasArithmetic(tokens: Token[]): boolean {
  return tokens.some(
    (t) =>
      (t.type === 'op' && (t.value === '+' || t.value === '-' || t.value === '*' || t.value === '/' || t.value === '%' || t.value === '^' || t.value === '!')) ||
      (t.type === 'ident' && t.value.toLowerCase() in FUNCTIONS),
  )
}

function evaluateTokenSpan(tokens: Token[], source: string): CalculationResult | null {
  if (!tokens.length || !tokens.some((t) => t.type === 'num') || !hasArithmetic(tokens)) return null
  try {
    const value = evaluateTokens(tokens)
    const exprText = source.slice(tokens[0].start, tokens[tokens.length - 1].end).trim()
    const result = cleanNumber(value)
    if (!result) return null
    return {
      kind: 'expression',
      expression: exprText,
      result,
      fact: `${exprText} = ${result}`,
    }
  } catch {
    return null
  }
}

function scanMathChunks(text: string): string[] {
  const normalized = normalizeMath(text)
  const chunks: string[] = []
  let current = ''
  for (const ch of normalized) {
    const allowed =
      isWhitespace(ch) ||
      isDigit(ch) ||
      isAsciiLetter(ch) ||
      ch === '_' ||
      ch === '.' ||
      ch === 'π' ||
      ch === 'ρ' ||
      ch === 'λ' ||
      ch === 'Δ' ||
      OPERATORS.includes(ch)
    if (allowed) {
      current += ch
    } else {
      if (current.trim()) chunks.push(current)
      current = ''
    }
  }
  if (current.trim()) chunks.push(current)
  return chunks
}

function findInChunk(chunk: string): CalculationResult | null {
  let tokens: Token[]
  try {
    tokens = tokenize(chunk)
  } catch {
    return null
  }
  if (!tokens.length) return null
  const hasEquals = tokens.some((t) => t.type === 'op' && t.value === '=')
  // Prefer a formal equation if the span contains '='; otherwise parse expressions.
  if (hasEquals) {
    for (let start = 0; start < tokens.length; start++) {
      for (let end = tokens.length; end > start + 2; end--) {
        const span = tokens.slice(start, end)
        if (!span.some((t) => t.type === 'op' && t.value === '=')) continue
        try {
          const solved = solveEquationTokens(span, chunk)
          if (solved) return solved
        } catch {
          // try a narrower span
        }
      }
    }
  }
  for (let start = 0; start < tokens.length; start++) {
    for (let end = tokens.length; end > start + 1; end--) {
      const span = tokens.slice(start, end)
      if (span.some((t) => t.type === 'op' && t.value === '=')) continue
      const result = evaluateTokenSpan(span, chunk)
      if (result) return result
    }
  }
  return null
}

/** Evaluate a formal expression or equation. Returns null when none is found. */
export function evaluateMathRequest(text: string): CalculationResult | null {
  if (!text.trim()) return null
  for (const chunk of scanMathChunks(text)) {
    const result = findInChunk(chunk)
    if (result) return result
  }
  return null
}

/** Hidden system block carrying a verified local calculation fact. */
export function buildCalculationBlock(result: CalculationResult): string {
  return result.fact
}
