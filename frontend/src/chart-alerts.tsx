import { useEffect, useRef, useState } from 'react'
import type { OptionMetrics } from './data'

type LocalMetric = 'ltp' | 'spot' | 'sma20' | 'ema20' | 'rsi14' | 'oi' | 'oiChange' | 'iv' | 'delta' | 'gamma' | 'theta' | 'vega'
type LocalOperator = 'above' | 'below'

interface LocalRule {
  id: string
  symbol: string
  metric: LocalMetric
  operator: LocalOperator
  threshold: number
  enabled: boolean
  firedAt?: string
}

interface ServerRule {
  id: string
  name: string
  symbol: string
  exchange: string
  metric: 'close' | 'volume' | 'sma20' | 'ema20' | 'rsi14'
  operator: 'above' | 'below' | 'crosses_above' | 'crosses_below'
  threshold: number
  cooldown_seconds: number
  enabled: boolean
  last_fired_at?: string | null
}

interface ServerEvent {
  id: number
  rule_id: string
  rule_name: string
  symbol: string
  exchange: string
  metric: string
  operator: string
  threshold: number
  actual_value: number
  candle_time: string
  created_at: string
}

const STORAGE_KEY = 'tradethesis-chart-alert-rules-v1'

function readRules(): LocalRule[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) as LocalRule[] : []
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

function metricValue(metrics: OptionMetrics | undefined, key: LocalMetric): number | undefined {
  if (!metrics) return undefined
  const value = metrics[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function displayMetric(key: LocalMetric): string {
  return ({
    ltp: 'Last price / premium', spot: 'Underlying spot',
    sma20: 'SMA 20', ema20: 'EMA 20', rsi14: 'RSI 14',
    oi: 'Open interest', oiChange: 'OI change',
    iv: 'Implied volatility', delta: 'Delta', gamma: 'Gamma',
    theta: 'Theta', vega: 'Vega',
  })[key]
}

function LocalChartAlertsPanel({ symbol, metrics }: { symbol: string; metrics?: OptionMetrics }) {
  const [rules, setRules] = useState<LocalRule[]>(readRules)
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification === 'undefined' ? 'denied' : Notification.permission,
  )
  const [metric, setMetric] = useState<LocalMetric>('ltp')
  const [operator, setOperator] = useState<LocalOperator>('above')
  const [threshold, setThreshold] = useState('')

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rules)) } catch { /* browser storage is optional */ }
  }, [rules])

  useEffect(() => {
    if (!metrics) return
    const now = new Date().toISOString()
    const fired = rules.filter(rule => {
      if (!rule.enabled || rule.firedAt || rule.symbol !== symbol) return false
      const value = metricValue(metrics, rule.metric)
      return value !== undefined && (rule.operator === 'above' ? value >= rule.threshold : value <= rule.threshold)
    })
    if (!fired.length) return
    const ids = new Set(fired.map(rule => rule.id))
    setRules(previous => previous.map(rule => ids.has(rule.id) ? { ...rule, firedAt: now, enabled: false } : rule))
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const rule of fired) {
        const value = metricValue(metrics, rule.metric)
        try {
          new Notification('TradeThesis alert · ' + symbol, {
            body: displayMetric(rule.metric) + ' reached ' + value + ' (threshold ' + rule.threshold + ')',
            tag: 'tradethesis-' + rule.id,
          })
        } catch { /* a blocked browser notification must not break in-app state */ }
      }
    }
  }, [metrics, rules, symbol])

  async function requestNotifications() {
    if (typeof Notification === 'undefined') return
    setPermission(await Notification.requestPermission())
  }

  function addRule() {
    const value = Number(threshold)
    if (!Number.isFinite(value) || threshold.trim() === '') return
    setRules(previous => [{
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      symbol, metric, operator, threshold: value, enabled: true,
    }, ...previous])
    setThreshold('')
  }

  const visible = rules.filter(rule => rule.symbol === symbol)
  return (
    <section className="chart-alerts">
      <div className="analytics-title">
        <div><span className="eyebrow">BROWSER-LOCAL MONITORING</span><h2>Chart alerts</h2></div>
        <div className="alert-notification-control">
          <span>{permission === 'granted' ? 'BROWSER NOTIFICATIONS ENABLED' : permission === 'denied' ? 'IN-APP ALERTS ONLY' : 'NOTIFICATIONS NOT ENABLED'}</span>
          {permission === 'default' && <button type="button" onClick={() => void requestNotifications()}>Enable notifications</button>}
        </div>
      </div>
      <div className="alert-create-row">
        <label><span>METRIC</span><select value={metric} onChange={event => setMetric(event.target.value as LocalMetric)}>
          <option value="ltp">Last price / premium</option><option value="spot">Underlying spot</option>
          <option value="sma20">SMA 20</option><option value="ema20">EMA 20</option><option value="rsi14">RSI 14</option>
          <option value="oi">Open interest</option><option value="oiChange">OI change</option><option value="iv">Implied volatility</option>
          <option value="delta">Delta</option><option value="gamma">Gamma</option><option value="theta">Theta</option><option value="vega">Vega</option>
        </select></label>
        <label><span>CONDITION</span><select value={operator} onChange={event => setOperator(event.target.value as LocalOperator)}>
          <option value="above">At or above</option><option value="below">At or below</option>
        </select></label>
        <label><span>VALUE</span><input type="number" step="any" value={threshold} onChange={event => setThreshold(event.target.value)} placeholder="Threshold" /></label>
        <button type="button" onClick={addRule} disabled={!threshold.trim() || !Number.isFinite(Number(threshold))}>Add local alert</button>
      </div>
      <div className="alert-rules">
        {visible.length === 0 ? <p className="analytics-empty">No browser-local alerts for this chart.</p> : visible.map(rule => (
          <div className="alert-rule" key={rule.id}>
            <span className="alert-rule-state">{rule.firedAt ? 'TRIGGERED' : rule.enabled ? 'ARMED' : 'PAUSED'}</span>
            <strong>{displayMetric(rule.metric)} {rule.operator === 'above' ? '≥' : '≤'} {rule.threshold}</strong>
            {rule.firedAt && <time>{new Date(rule.firedAt).toLocaleTimeString()}</time>}
            {rule.firedAt && <button type="button" onClick={() => setRules(previous => previous.map(item => item.id === rule.id ? { ...item, enabled: true, firedAt: undefined } : item))}>Re-arm</button>}
            {!rule.firedAt && <button type="button" onClick={() => setRules(previous => previous.map(item => item.id === rule.id ? { ...item, enabled: !item.enabled } : item))}>{rule.enabled ? 'Pause' : 'Resume'}</button>}
            <button type="button" className="alert-remove" onClick={() => setRules(previous => previous.filter(item => item.id !== rule.id))}>Remove</button>
          </div>
        ))}
      </div>
      <p className="chart-alerts-note">These rules live in this browser and only run while the workstation is open. Use server-side alerts on Indian underlying tick feeds for independent monitoring.</p>
    </section>
  )
}

function ServerChartAlertsPanel({ symbol, exchange }: { symbol: string; exchange: string }) {
  const [rules, setRules] = useState<ServerRule[]>([])
  const [events, setEvents] = useState<ServerEvent[]>([])
  const [metric, setMetric] = useState<ServerRule['metric']>('close')
  const [operator, setOperator] = useState<ServerRule['operator']>('above')
  const [threshold, setThreshold] = useState('')
  const [cooldown, setCooldown] = useState('60')
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification === 'undefined' ? 'denied' : Notification.permission,
  )
  const [status, setStatus] = useState('Loading persistent server rules…')
  const cursor = useRef(0)

  async function loadRules(signal?: AbortSignal) {
    const response = await fetch('/api/chart/alerts?symbol=' + encodeURIComponent(symbol), { signal })
    if (!response.ok) throw new Error('Chart alert service returned HTTP ' + response.status)
    const payload = await response.json() as { rules?: ServerRule[] }
    setRules((payload.rules ?? []).filter(rule => rule.exchange === exchange))
  }

  useEffect(() => {
    const controller = new AbortController()
    cursor.current = 0
    setEvents([])
    setStatus('Loading persistent server rules…')
    void loadRules(controller.signal).then(() => setStatus('Server-side rules are evaluated on committed 1-minute candles, even while this browser is closed.'))
      .catch(error => { if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : 'Unable to load chart alerts') })
    return () => controller.abort()
  }, [symbol, exchange])

  useEffect(() => {
    let stopped = false
    const poll = async (initial: boolean) => {
      try {
        const params = new URLSearchParams({ symbol, after_id: String(cursor.current), limit: '50' })
        const response = await fetch('/api/chart/alerts/history?' + params.toString())
        if (!response.ok) throw new Error('Chart alert history returned HTTP ' + response.status)
        const payload = await response.json() as { events?: ServerEvent[] }
        if (stopped) return
        const next = (payload.events ?? []).filter(event => event.exchange === exchange).sort((a, b) => a.id - b.id)
        if (next.length) {
          cursor.current = Math.max(cursor.current, ...next.map(event => event.id))
          setEvents(previous => [...next, ...previous].slice(0, 12))
          if (!initial && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            for (const event of next) {
              try {
                new Notification('TradeThesis server alert · ' + event.symbol, {
                  body: event.rule_name + ': ' + event.metric + ' = ' + event.actual_value + ' (threshold ' + event.threshold + ')',
                  tag: 'tradethesis-server-' + event.id,
                })
              } catch { /* notification is optional */ }
            }
          }
        }
      } catch (error) {
        if (!stopped) setStatus(error instanceof Error ? error.message : 'Unable to poll server alerts')
      }
    }
    void poll(true)
    const timer = window.setInterval(() => { void poll(false) }, 5000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [symbol, exchange])

  async function createRule() {
    const value = Number(threshold)
    const delay = Number(cooldown)
    if (!Number.isFinite(value) || threshold.trim() === '') return
    try {
      const response = await fetch('/api/chart/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: symbol + ' ' + metric.toUpperCase() + ' ' + operator + ' ' + value,
          symbol, exchange, metric, operator, threshold: value,
          cooldown_seconds: delay,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.detail ?? 'Unable to create server alert')
      setRules(previous => [payload as ServerRule, ...previous])
      setThreshold('')
      setStatus('Server alert saved. It is evaluated by the Options Dashboard backend.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to create server alert')
    }
  }

  async function setEnabled(rule: ServerRule, enabled: boolean) {
    try {
      const response = await fetch('/api/chart/alerts/' + encodeURIComponent(rule.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.detail ?? 'Unable to update server alert')
      setRules(previous => previous.map(item => item.id === rule.id ? payload as ServerRule : item))
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to update server alert')
    }
  }

  async function removeRule(rule: ServerRule) {
    try {
      const response = await fetch('/api/chart/alerts/' + encodeURIComponent(rule.id), { method: 'DELETE' })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.detail ?? 'Unable to remove server alert')
      setRules(previous => previous.filter(item => item.id !== rule.id))
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to remove server alert')
    }
  }

  async function requestNotifications() {
    if (typeof Notification === 'undefined') return
    setPermission(await Notification.requestPermission())
  }

  return (
    <section className="chart-alerts">
      <div className="analytics-title">
        <div><span className="eyebrow">SERVER-SIDE MONITORING</span><h2>Chart alerts · {exchange}</h2></div>
        <div className="alert-notification-control">
          <span>{permission === 'granted' ? 'BROWSER NOTIFICATIONS ENABLED' : permission === 'denied' ? 'IN-APP HISTORY ONLY' : 'NOTIFICATIONS NOT ENABLED'}</span>
          {permission === 'default' && <button type="button" onClick={() => void requestNotifications()}>Enable notifications</button>}
        </div>
      </div>
      <div className="alert-create-row">
        <label><span>METRIC</span><select value={metric} onChange={event => setMetric(event.target.value as ServerRule['metric'])}>
          <option value="close">Last close</option><option value="volume">1m volume</option>
          <option value="sma20">SMA 20</option><option value="ema20">EMA 20</option><option value="rsi14">RSI 14</option>
        </select></label>
        <label><span>CONDITION</span><select value={operator} onChange={event => setOperator(event.target.value as ServerRule['operator'])}>
          <option value="above">At or above</option><option value="below">At or below</option>
          <option value="crosses_above">Crosses above</option><option value="crosses_below">Crosses below</option>
        </select></label>
        <label><span>THRESHOLD</span><input type="number" step="any" value={threshold} onChange={event => setThreshold(event.target.value)} placeholder="Value" /></label>
        <label><span>COOLDOWN (SEC)</span><input type="number" min="15" max="86400" value={cooldown} onChange={event => setCooldown(event.target.value)} /></label>
        <button type="button" onClick={() => void createRule()} disabled={!threshold.trim() || !Number.isFinite(Number(threshold)) || !Number.isInteger(Number(cooldown)) || Number(cooldown) < 15 || Number(cooldown) > 86400}>Save server alert</button>
      </div>
      <div className="alert-rules">
        {rules.length === 0 ? <p className="analytics-empty">No server rules for {symbol} on {exchange}. The backend evaluates rules whenever it commits a new 1-minute candle.</p> : rules.map(rule => (
          <div className="alert-rule" key={rule.id}>
            <span className="alert-rule-state">{rule.enabled ? 'SERVER ARMED' : 'PAUSED'}</span>
            <strong>{rule.name}</strong>
            <small>{rule.metric} {rule.operator.replace('_', ' ')} {rule.threshold} · {rule.cooldown_seconds}s cooldown</small>
            {rule.last_fired_at && <time>Last fired {new Date(rule.last_fired_at).toLocaleString()}</time>}
            <button type="button" onClick={() => void setEnabled(rule, !rule.enabled)}>{rule.enabled ? 'Pause' : 'Resume'}</button>
            <button type="button" className="alert-remove" onClick={() => void removeRule(rule)}>Remove</button>
          </div>
        ))}
      </div>
      <div className="chart-alert-history">
        <strong>Recent server triggers</strong>
        {events.length === 0 ? <span>No triggers received in this browser session.</span> : events.slice(0, 5).map(event => (
          <div key={event.id}><time>{new Date(event.created_at).toLocaleTimeString()}</time><strong>{event.rule_name}</strong><span>{event.actual_value} / {event.threshold}</span></div>
        ))}
      </div>
      <p className="chart-alerts-note">{status}</p>
      <p className="chart-alerts-note">Server rules currently cover Indian underlying instruments with committed 1-minute candles. Options premiums, Binance/OKX and Biquote are not evaluated server-side because those feeds are not currently ingested by this backend.</p>
    </section>
  )
}

export function ChartAlertsPanel({
  symbol,
  metrics,
  exchange,
  serverSupported = false,
}: {
  symbol: string
  metrics?: OptionMetrics
  exchange?: string
  serverSupported?: boolean
}) {
  if (serverSupported && exchange && ['NSE', 'BSE', 'MCX'].includes(exchange)) {
    return <ServerChartAlertsPanel symbol={symbol} exchange={exchange} />
  }
  return <LocalChartAlertsPanel symbol={symbol} metrics={metrics} />
}
