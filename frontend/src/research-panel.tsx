import { hasIndicator, registerIndicator, type Bar, type Chart, type IndicatorDescriptor } from 'openalgo-charts'
import { useState } from 'react'
import { compileFormula, runLongOnlyBacktest, type BacktestResult } from './strategy-engine'

export interface SavedCustomStudy {
  id: string
  name: string
  formula: string
  color: string
}

const STORAGE_KEY = 'tradethesis-custom-studies-v1'

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'study'
}

function hash(value: string): string {
  let result = 2166136261
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i)
    result = Math.imul(result, 16777619)
  }
  return (result >>> 0).toString(16)
}

export function readSavedCustomStudies(): SavedCustomStudy[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is SavedCustomStudy =>
      Boolean(item) && typeof item === 'object'
      && typeof (item as SavedCustomStudy).id === 'string'
      && typeof (item as SavedCustomStudy).name === 'string'
      && typeof (item as SavedCustomStudy).formula === 'string'
      && typeof (item as SavedCustomStudy).color === 'string',
    ).slice(0, 100)
  } catch { return [] }
}

export function persistCustomStudy(study: SavedCustomStudy): void {
  const current = readSavedCustomStudies().filter(item => item.id !== study.id)
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...current, study].slice(-100)))
}

interface SavedStrategy {
  id: string
  name: string
  entry: string
  exit: string
  savedAt: string
}

const STRATEGY_STORAGE_KEY = 'tradethesis-saved-strategies-v1'

function readSavedStrategies(): SavedStrategy[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STRATEGY_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is SavedStrategy =>
      Boolean(item) && typeof item === 'object'
      && typeof (item as SavedStrategy).id === 'string'
      && typeof (item as SavedStrategy).name === 'string'
      && typeof (item as SavedStrategy).entry === 'string'
      && typeof (item as SavedStrategy).exit === 'string',
    ).slice(0, 100)
  } catch { return [] }
}

function persistStrategy(strategy: SavedStrategy): void {
  const current = readSavedStrategies().filter(item => item.id !== strategy.id)
  window.localStorage.setItem(STRATEGY_STORAGE_KEY, JSON.stringify([...current, strategy].slice(-100)))
}

export function registerCustomStudy(study: SavedCustomStudy): void {
  if (hasIndicator(study.id)) return
  const calculate = compileFormula(study.formula)
  const descriptor: IndicatorDescriptor = {
    id: study.id,
    name: study.name,
    category: 'Custom',
    placement: 'onchart',
    inputs: [],
    plots: [{
      key: 'value',
      title: study.name,
      type: 'line',
      style: { color: study.color, lineWidth: 1.8 },
    }],
    calc(bars: readonly Bar[]) {
      const values = calculate(bars)
      return { value: [...values].map(value => Number.isFinite(value) ? value : null) }
    },
  }
  registerIndicator(descriptor)
}

export function restoreCustomStudies(): void {
  for (const study of readSavedCustomStudies()) {
    try { registerCustomStudy(study) } catch { /* already registered in this page */ }
  }
}

export function createCustomStudy(name: string, formula: string, color: string): SavedCustomStudy {
  const cleanName = name.trim().slice(0, 48)
  const cleanFormula = formula.trim()
  if (!cleanName) throw new Error('Give the indicator a name')
  if (!cleanFormula) throw new Error('Enter a formula')
  compileFormula(cleanFormula)
  return {
    id: 'tt-user-' + slug(cleanName) + '-' + hash(cleanName + ':' + cleanFormula),
    name: cleanName,
    formula: cleanFormula,
    color,
  }
}

const DEFAULT_ENTRY = 'crossesAbove(ema(close, 9), ema(close, 21))'
const DEFAULT_EXIT = 'crossesBelow(ema(close, 9), ema(close, 21))'

export function ResearchPanel({ chart, bars, revision }: {
  chart?: Chart
  bars: readonly Bar[]
  revision: number
}) {
  const [name, setName] = useState('My moving average')
  const [formula, setFormula] = useState('sma(close, 20)')
  const [color, setColor] = useState('#d89b32')
  const [entry, setEntry] = useState(DEFAULT_ENTRY)
  const [exit, setExit] = useState(DEFAULT_EXIT)
  const [capital, setCapital] = useState('100000')
  const [position, setPosition] = useState('100')
  const [commission, setCommission] = useState('3')
  const [slippage, setSlippage] = useState('2')
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [savedStudies, setSavedStudies] = useState<SavedCustomStudy[]>(readSavedCustomStudies)
  const [selectedStudy, setSelectedStudy] = useState('')
  const [strategyName, setStrategyName] = useState('EMA 9/21 crossover')
  const [savedStrategies, setSavedStrategies] = useState<SavedStrategy[]>(readSavedStrategies)
  const [selectedStrategy, setSelectedStrategy] = useState('')

  function addStudy() {
    try {
      if (!chart) throw new Error('Chart is not ready')
      const study = createCustomStudy(name, formula, color)
      registerCustomStudy(study)
      chart.addIndicator(study.id)
      persistCustomStudy(study)
      setSavedStudies(readSavedCustomStudies())
      setSelectedStudy(study.id)
      setError('Added ' + study.name + ' to the active chart')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add indicator')
    }
  }

  function addSavedStudy() {
    try {
      if (!chart) throw new Error('Chart is not ready')
      const study = savedStudies.find(item => item.id === selectedStudy)
      if (!study) throw new Error('Choose a saved study first')
      registerCustomStudy(study)
      chart.addIndicator(study.id)
      setError('Added saved study ' + study.name)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add saved study')
    }
  }

  function saveStrategy() {
    try {
      const cleanName = strategyName.trim().slice(0, 48)
      if (!cleanName) throw new Error('Give the strategy a name')
      compileFormula(entry)
      compileFormula(exit)
      const strategy: SavedStrategy = {
        id: 'tt-strategy-' + hash(cleanName + ':' + entry + ':' + exit),
        name: cleanName,
        entry: entry.trim(),
        exit: exit.trim(),
        savedAt: new Date().toISOString(),
      }
      persistStrategy(strategy)
      setSavedStrategies(readSavedStrategies())
      setSelectedStrategy(strategy.id)
      setError('Saved strategy ' + cleanName + ' in this browser')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save strategy')
    }
  }

  function loadStrategy() {
    const strategy = savedStrategies.find(item => item.id === selectedStrategy)
    if (!strategy) return
    setStrategyName(strategy.name)
    setEntry(strategy.entry)
    setExit(strategy.exit)
    setResult(null)
    setError('Loaded strategy ' + strategy.name)
  }

  function runBacktest() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const next = runLongOnlyBacktest(bars, entry, exit, {
        initialCapital: Number(capital),
        positionPercent: Number(position),
        commissionBps: Number(commission),
        slippageBps: Number(slippage),
      })
      setResult(next)
      setError('Backtest completed on ' + bars.length + ' loaded bars')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Backtest failed')
    } finally {
      setBusy(false)
    }
  }

  const currency = (value: number) => value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
  const latest = result?.trades.at(-1)

  return (
    <section className="research-panel">
      <div className="research-panel__head">
        <div><span className="eyebrow">RESEARCH WORKBENCH</span><h2>Custom studies & strategy lab</h2></div>
        <span className="research-panel__count">{bars.length} bars loaded · data revision {revision}</span>
      </div>
      <div className="research-panel__grid">
        <div className="research-card">
          <h3>Custom indicator</h3>
          <p>Write a safe formula and register it as a native chart indicator. No JavaScript execution or eval.</p>
          <label>Name<input value={name} maxLength={48} onChange={event => setName(event.target.value)} /></label>
          <label>Formula<textarea rows={3} value={formula} onChange={event => setFormula(event.target.value)} /></label>
          <div className="research-inline">
            <label>Line colour<input type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
            <button type="button" onClick={addStudy} disabled={!chart || bars.length === 0}>Add to chart</button>
          </div>
          {savedStudies.length > 0 && <div className="research-inline">
            <label>Saved studies<select value={selectedStudy} onChange={event => setSelectedStudy(event.target.value)}>
              <option value="">Choose saved study</option>
              {savedStudies.map(study => <option key={study.id} value={study.id}>{study.name}</option>)}
            </select></label>
            <button type="button" onClick={addSavedStudy} disabled={!chart || !selectedStudy}>Add saved</button>
          </div>}
          <small>Fields: open, high, low, close, volume, hl2, hlc3, ohlc4. Functions: sma, ema, rsi, atr, highest, lowest, crossover, crossunder, abs, min, max, nz.</small>
        </div>
        <div className="research-card">
          <h3>Long-only strategy backtest</h3>
          <p>Signals are evaluated at candle close and filled at the next candle open. Open positions close on the final loaded bar.</p>
          <label>Strategy name<input value={strategyName} maxLength={48} onChange={event => setStrategyName(event.target.value)} /></label>
          {savedStrategies.length > 0 && <div className="research-inline">
            <label>Saved strategies<select value={selectedStrategy} onChange={event => setSelectedStrategy(event.target.value)}>
              <option value="">Choose saved strategy</option>
              {savedStrategies.map(strategy => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}
            </select></label>
            <button type="button" onClick={loadStrategy} disabled={!selectedStrategy}>Load</button>
          </div>}
          <label>Entry condition<textarea rows={2} value={entry} onChange={event => setEntry(event.target.value)} /></label>
          <label>Exit condition<textarea rows={2} value={exit} onChange={event => setExit(event.target.value)} /></label>
          <div className="research-fields">
            <label>Capital<input type="number" min="1" value={capital} onChange={event => setCapital(event.target.value)} /></label>
            <label>Position %<input type="number" min="1" max="100" value={position} onChange={event => setPosition(event.target.value)} /></label>
            <label>Commission bps<input type="number" min="0" value={commission} onChange={event => setCommission(event.target.value)} /></label>
            <label>Slippage bps<input type="number" min="0" value={slippage} onChange={event => setSlippage(event.target.value)} /></label>
          </div>
          <div className="research-inline">
            <button type="button" onClick={saveStrategy}>Save strategy</button>
            <button type="button" onClick={runBacktest} disabled={busy || bars.length < 3}>{busy ? 'Running…' : 'Run backtest'}</button>
          </div>
          {result && <div className="backtest-results">
            <div><span>Final capital</span><strong>₹{currency(result.finalCapital)}</strong></div>
            <div><span>Total return</span><strong>{result.totalReturnPct.toFixed(2)}%</strong></div>
            <div><span>Max drawdown</span><strong>{result.maxDrawdownPct.toFixed(2)}%</strong></div>
            <div><span>Trades</span><strong>{result.tradeCount}</strong></div>
            <div><span>Profit factor</span><strong>{result.profitFactor === null ? '∞' : result.profitFactor.toFixed(2)}</strong></div>
            <div><span>Latest trade</span><strong>{latest ? '₹' + currency(latest.pnl) : '—'}</strong></div>
          </div>}
        </div>
      </div>
      {error && <p className="research-status" role="status">{error}</p>}
      <p className="research-disclaimer">This is a research/backtest tool, not a broker execution system. Results use only the bars currently loaded in the chart. They exclude taxes, exchange fees, funding, market impact, corporate actions and unfilled orders; sampled option bars are not complete tick OHLC.</p>
    </section>
  )
}
