import type { Bar } from 'openalgo-charts'

type Node =
  | { kind: 'number'; value: number }
  | { kind: 'name'; name: string }
  | { kind: 'unary'; op: string; child: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'call'; name: string; args: Node[] }

interface Token { kind: 'number' | 'name' | 'op' | 'eof'; value: string; at: number }

const PRECEDENCE: Record<string, number> = {
  '||': 1, '&&': 2, '==': 3, '!=': 3, '>': 4, '>=': 4, '<': 4, '<=': 4,
  '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 7,
}
const FIELDS = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4'])
const FUNCTIONS = new Set([
  'sma', 'ema', 'rsi', 'atr', 'highest', 'lowest', 'crossover', 'crossunder',
  'crossesabove', 'crossesbelow', 'abs', 'min', 'max', 'sqrt', 'round',
  'floor', 'ceil', 'log', 'nz',
])

function tokenize(source: string): Token[] {
  if (source.length > 500) throw new Error('Formula is too long (maximum 500 characters)')
  const tokens: Token[] = []
  let at = 0
  while (at < source.length) {
    if (/\s/.test(source[at]!)) { at++; continue }
    const rest = source.slice(at)
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest)
    if (number) {
      tokens.push({ kind: 'number', value: number[0], at })
      at += number[0].length
      continue
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)
    if (name) {
      tokens.push({ kind: 'name', value: name[0], at })
      at += name[0].length
      continue
    }
    const op = /^(?:>=|<=|==|!=|&&|\|\||[+\-*/%^><!(),])/.exec(rest)
    if (op) {
      tokens.push({ kind: 'op', value: op[0], at })
      at += op[0].length
      continue
    }
    throw new Error('Unexpected character at position ' + (at + 1))
  }
  tokens.push({ kind: 'eof', value: '', at })
  if (tokens.length > 160) throw new Error('Formula is too complex (maximum 160 tokens)')
  return tokens
}

class Parser {
  private index = 0
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const result = this.expression(0, 0)
    if (this.peek().kind !== 'eof') this.fail('Unexpected token')
    return result
  }

  private expression(min: number, depth: number): Node {
    if (depth > 32) this.fail('Formula nesting is too deep')
    let left = this.prefix(depth + 1)
    while (true) {
      const token = this.peek()
      const precedence = PRECEDENCE[token.value]
      if (token.kind !== 'op' || precedence === undefined || precedence < min) break
      this.index++
      const right = this.expression(precedence + (token.value === '^' ? 0 : 1), depth + 1)
      left = { kind: 'binary', op: token.value, left, right }
    }
    return left
  }

  private prefix(depth: number): Node {
    const token = this.peek()
    if (token.kind === 'number') {
      this.index++
      return { kind: 'number', value: Number(token.value) }
    }
    if (token.kind === 'op' && ['+', '-', '!'].includes(token.value)) {
      this.index++
      return { kind: 'unary', op: token.value, child: this.expression(8, depth + 1) }
    }
    if (token.kind === 'op' && token.value === '(') {
      this.index++
      const value = this.expression(0, depth + 1)
      this.expect(')')
      return value
    }
    if (token.kind === 'name') {
      this.index++
      const name = token.value.toLowerCase()
      if (this.peek().value !== '(') return { kind: 'name', name }
      this.index++
      const args: Node[] = []
      if (this.peek().value !== ')') {
        while (true) {
          args.push(this.expression(0, depth + 1))
          if (this.peek().value !== ',') break
          this.index++
          if (args.length >= 8) this.fail('Functions accept at most 8 arguments')
        }
      }
      this.expect(')')
      if (!FUNCTIONS.has(name)) this.fail('Unknown function "' + name + '"')
      return { kind: 'call', name, args }
    }
    this.fail('Expected a number, field, function or parenthesized expression')
  }

  private peek(): Token { return this.tokens[this.index] ?? { kind: 'eof', value: '', at: 0 } }
  private expect(value: string): void {
    if (this.peek().value !== value) this.fail('Expected "' + value + '"')
    this.index++
  }
  private fail(message: string): never {
    const token = this.peek()
    throw new Error(message + ' at position ' + (token.at + 1))
  }
}

type SeriesValue = Float64Array | number

function asSeries(value: SeriesValue, length: number): Float64Array {
  if (typeof value !== 'number') return value
  const result = new Float64Array(length)
  result.fill(value)
  return result
}

function numeric(value: number): number {
  return Number.isFinite(value) ? value : Number.NaN
}

function rollingAverage(input: Float64Array, period: number): Float64Array {
  const out = new Float64Array(input.length)
  out.fill(Number.NaN)
  const n = Math.max(1, Math.min(5000, Math.floor(period)))
  let sum = 0
  let invalid = 0
  for (let i = 0; i < input.length; i++) {
    if (Number.isFinite(input[i])) sum += input[i]!
    else invalid++
    if (i >= n) {
      if (Number.isFinite(input[i - n])) sum -= input[i - n]!
      else invalid--
    }
    if (i >= n - 1 && invalid === 0) out[i] = sum / n
  }
  return out
}

function exponentialAverage(input: Float64Array, period: number): Float64Array {
  const out = new Float64Array(input.length)
  out.fill(Number.NaN)
  const n = Math.max(1, Math.min(5000, Math.floor(period)))
  const alpha = 2 / (n + 1)
  let seed = 0
  let seeded = false
  let previous = Number.NaN
  for (let i = 0; i < input.length; i++) {
    const value = input[i]!
    if (!Number.isFinite(value)) continue
    if (!seeded) {
      seed += value
      if (i >= n - 1) {
        previous = seed / n
        out[i] = previous
        seeded = true
      }
    } else {
      previous = value * alpha + previous * (1 - alpha)
      out[i] = previous
    }
  }
  return out
}

function relativeStrength(input: Float64Array, period: number): Float64Array {
  const out = new Float64Array(input.length)
  out.fill(Number.NaN)
  const n = Math.max(1, Math.min(5000, Math.floor(period)))
  if (input.length <= n) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= n; i++) {
    const change = input[i]! - input[i - 1]!
    if (!Number.isFinite(change)) return out
    if (change > 0) gain += change
    else loss -= change
  }
  let avgGain = gain / n
  let avgLoss = loss / n
  const value = () => avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss)
  out[n] = value()
  for (let i = n + 1; i < input.length; i++) {
    const change = input[i]! - input[i - 1]!
    if (!Number.isFinite(change)) continue
    avgGain = (avgGain * (n - 1) + Math.max(change, 0)) / n
    avgLoss = (avgLoss * (n - 1) + Math.max(-change, 0)) / n
    out[i] = value()
  }
  return out
}

function averageTrueRange(bars: readonly Bar[], period: number): Float64Array {
  const tr = new Float64Array(bars.length)
  tr.fill(Number.NaN)
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!
    const previousClose = i ? bars[i - 1]!.close : bar.open
    tr[i] = Math.max(bar.high - bar.low, Math.abs(bar.high - previousClose), Math.abs(bar.low - previousClose))
  }
  return exponentialAverage(tr, Math.max(1, Math.floor(period)))
}

function evaluate(node: Node, bars: readonly Bar[]): SeriesValue {
  const length = bars.length
  if (node.kind === 'number') return node.value
  if (node.kind === 'name') {
    if (node.name === 'true') return 1
    if (node.name === 'false') return 0
    if (!FIELDS.has(node.name)) throw new Error('Unknown field "' + node.name + '"')
    const out = new Float64Array(length)
    for (let i = 0; i < length; i++) {
      const bar = bars[i]!
      const value = node.name === 'hl2' ? (bar.high + bar.low) / 2
        : node.name === 'hlc3' ? (bar.high + bar.low + bar.close) / 3
          : node.name === 'ohlc4' ? (bar.open + bar.high + bar.low + bar.close) / 4
            : (bar as unknown as Record<string, number>)[node.name]
      out[i] = typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN
    }
    return out
  }
  if (node.kind === 'unary') {
    const value = evaluate(node.child, bars)
    if (typeof value === 'number') return node.op === '-' ? -value : node.op === '!' ? (value ? 0 : 1) : value
    return Float64Array.from(value, item => node.op === '-' ? -item : node.op === '!' ? (item ? 0 : 1) : item)
  }
  if (node.kind === 'binary') {
    const left = evaluate(node.left, bars)
    const right = evaluate(node.right, bars)
    if (typeof left === 'number' && typeof right === 'number') return applyBinary(node.op, left, right)
    const a = asSeries(left, length)
    const b = asSeries(right, length)
    const out = new Float64Array(length)
    for (let i = 0; i < length; i++) out[i] = applyBinary(node.op, a[i]!, b[i]!)
    return out
  }
  const args = node.args.map(arg => evaluate(arg, bars))
  const first = args[0]
  if (first === undefined) throw new Error(node.name + ' requires arguments')
  const source = asSeries(first, length)
  const periodValue = typeof args[1] === 'number' ? args[1] : args[1]?.[0]
  const period = Number.isFinite(periodValue) ? Number(periodValue) : 14

  switch (node.name) {
    case 'sma': return rollingAverage(source, period)
    case 'ema': return exponentialAverage(source, period)
    case 'rsi': return relativeStrength(source, period)
    case 'atr':
      if (args.length !== 1) throw new Error('atr(period) expects one argument')
      return averageTrueRange(bars, typeof first === 'number' ? first : 14)
    case 'highest':
    case 'lowest': {
      const n = Math.max(1, Math.min(5000, Math.floor(period)))
      const out = new Float64Array(length); out.fill(Number.NaN)
      for (let i = n - 1; i < length; i++) {
        const window = source.slice(i - n + 1, i + 1)
        if ([...window].some(value => !Number.isFinite(value))) continue
        out[i] = node.name === 'highest' ? Math.max(...window) : Math.min(...window)
      }
      return out
    }
    case 'crossover':
    case 'crossesabove':
    case 'crossunder':
    case 'crossesbelow': {
      if (args.length !== 2) throw new Error(node.name + '(a, b) expects two arguments')
      const a = source
      const b = asSeries(args[1]!, length)
      const out = new Float64Array(length); out.fill(0)
      for (let i = 1; i < length; i++) {
        if (node.name === 'crossover' || node.name === 'crossesabove') out[i] = a[i]! > b[i]! && a[i - 1]! <= b[i - 1]! ? 1 : 0
        else out[i] = a[i]! < b[i]! && a[i - 1]! >= b[i - 1]! ? 1 : 0
      }
      return out
    }
    case 'abs': return mapNumeric(args[0]!, length, Math.abs)
    case 'sqrt': return mapNumeric(args[0]!, length, value => Math.sqrt(value))
    case 'round': return mapNumeric(args[0]!, length, Math.round)
    case 'floor': return mapNumeric(args[0]!, length, Math.floor)
    case 'ceil': return mapNumeric(args[0]!, length, Math.ceil)
    case 'log': return mapNumeric(args[0]!, length, Math.log)
    case 'min':
    case 'max': {
      if (args.length !== 2) throw new Error(node.name + '(a, b) expects two arguments')
      const a = asSeries(args[0]!, length)
      const b = asSeries(args[1]!, length)
      return Float64Array.from(a, (value, i) => node.name === 'min' ? Math.min(value, b[i]!) : Math.max(value, b[i]!))
    }
    case 'nz': {
      if (args.length > 2) throw new Error('nz(value, replacement) accepts at most two arguments')
      const fallback = args[1] === undefined ? 0 : args[1]
      const replacement = typeof fallback === 'number' ? fallback : 0
      return Float64Array.from(source, value => Number.isFinite(value) ? value : replacement)
    }
    default: throw new Error('Unsupported function "' + node.name + '"')
  }
}

function mapNumeric(value: SeriesValue, length: number, fn: (n: number) => number): SeriesValue {
  return typeof value === 'number' ? fn(value) : Float64Array.from(value, fn)
}

function applyBinary(op: string, a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN
  switch (op) {
    case '+': return a + b
    case '-': return a - b
    case '*': return a * b
    case '/': return b === 0 ? Number.NaN : a / b
    case '%': return b === 0 ? Number.NaN : a % b
    case '^': return a ** b
    case '>': return a > b ? 1 : 0
    case '>=': return a >= b ? 1 : 0
    case '<': return a < b ? 1 : 0
    case '<=': return a <= b ? 1 : 0
    case '==': return a === b ? 1 : 0
    case '!=': return a !== b ? 1 : 0
    case '&&': return a !== 0 && b !== 0 ? 1 : 0
    case '||': return a !== 0 || b !== 0 ? 1 : 0
    default: return Number.NaN
  }
}

export function compileFormula(source: string): (bars: readonly Bar[]) => Float64Array {
  const ast = new Parser(tokenize(source.trim())).parse()
  return (bars) => {
    const result = evaluate(ast, bars)
    return asSeries(result, bars.length)
  }
}

export function evaluateFormula(source: string, bars: readonly Bar[]): (number | null)[] {
  const values = compileFormula(source)(bars)
  return [...values].map(value => Number.isFinite(value) ? value : null)
}

export interface BacktestTrade {
  entryTime: number
  exitTime: number
  entryPrice: number
  exitPrice: number
  quantity: number
  pnl: number
  returnPct: number
}

export interface BacktestResult {
  initialCapital: number
  finalCapital: number
  totalReturnPct: number
  maxDrawdownPct: number
  tradeCount: number
  profitFactor: number | null
  trades: BacktestTrade[]
}

export function runLongOnlyBacktest(
  bars: readonly Bar[],
  entryExpression: string,
  exitExpression: string,
  options: { initialCapital?: number; positionPercent?: number; commissionBps?: number; slippageBps?: number } = {},
): BacktestResult {
  if (bars.length < 3) throw new Error('Backtest requires at least 3 bars')
  const entries = compileFormula(entryExpression)(bars)
  const exits = compileFormula(exitExpression)(bars)
  const initialCapital = options.initialCapital ?? 100000
  const positionPercent = options.positionPercent ?? 100
  const commission = (options.commissionBps ?? 0) / 10000
  const slippage = (options.slippageBps ?? 0) / 10000
  if (!Number.isFinite(initialCapital) || initialCapital <= 0) throw new Error('Initial capital must be positive')
  if (!Number.isFinite(positionPercent) || positionPercent <= 0 || positionPercent > 100) throw new Error('Position size must be between 0 and 100')
  if (![commission, slippage].every(value => Number.isFinite(value) && value >= 0 && value <= 0.1)) throw new Error('Costs must be between 0 and 1000 basis points')

  let equity = initialCapital
  let peak = equity
  let maxDrawdown = 0
  let position: { index: number; price: number; quantity: number; entryFee: number } | null = null
  const trades: BacktestTrade[] = []
  for (let i = 0; i < bars.length - 1; i++) {
    const next = bars[i + 1]!
    if (!position && entries[i]! > 0 && Number.isFinite(next.open) && next.open > 0) {
      const fill = next.open * (1 + slippage)
      const notional = equity * positionPercent / 100
      const quantity = notional / fill
      position = { index: i + 1, price: fill, quantity, entryFee: notional * commission }
    } else if (position && exits[i]! > 0 && Number.isFinite(next.open) && next.open > 0) {
      const fill = next.open * (1 - slippage)
      const exitNotional = position.quantity * fill
      const exitFee = exitNotional * commission
      const pnl = position.quantity * (fill - position.price) - position.entryFee - exitFee
      const grossNotional = position.quantity * position.price
      const netPnl = pnl
      equity += netPnl
      trades.push({
        entryTime: bars[position.index]!.time,
        exitTime: next.time,
        entryPrice: position.price,
        exitPrice: fill,
        quantity: position.quantity,
        pnl: netPnl,
        returnPct: grossNotional > 0 ? netPnl / grossNotional * 100 : 0,
      })
      position = null
    }
    const mark = position
      ? equity + position.quantity * (bars[i + 1]!.close - position.price) - position.entryFee
      : equity
    peak = Math.max(peak, mark)
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - mark) / peak * 100)
  }
  if (position) {
    const last = bars[bars.length - 1]!
    const fill = last.close * (1 - slippage)
    const exitNotional = position.quantity * fill
    const pnl = position.quantity * (fill - position.price) - position.entryFee - exitNotional * commission
    const grossNotional = position.quantity * position.price
    equity += pnl
    trades.push({
      entryTime: bars[position.index]!.time, exitTime: last.time,
      entryPrice: position.price, exitPrice: fill, quantity: position.quantity,
      pnl, returnPct: grossNotional > 0 ? pnl / grossNotional * 100 : 0,
    })
  }
  const grossProfit = trades.filter(trade => trade.pnl > 0).reduce((sum, trade) => sum + trade.pnl, 0)
  const grossLoss = Math.abs(trades.filter(trade => trade.pnl < 0).reduce((sum, trade) => sum + trade.pnl, 0))
  return {
    initialCapital,
    finalCapital: equity,
    totalReturnPct: (equity / initialCapital - 1) * 100,
    maxDrawdownPct: maxDrawdown,
    tradeCount: trades.length,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    trades,
  }
}
