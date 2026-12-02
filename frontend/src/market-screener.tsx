import { useRef, useState } from 'react'
import type { GlobalMarketInstrument, TrackedCashInstrument } from './api'
import { fetchCryptoCandles, fetchUnderlyingCandles } from './api'
import { fetchBiquoteCandles } from './global-market'
import { calculateTechnicalMetrics, mapCryptoCandles, mapUnderlyingCandles } from './data'

type CandidateKind = 'INDEX' | 'STOCK' | 'COMMODITY' | 'GLOBAL' | 'BTC'

interface Candidate {
  symbol: string
  exchange: string
  kind: CandidateKind
  name: string
  date: string
}

interface ScanRow extends Candidate {
  last: number
  changePct: number
  rsi?: number
  sma20?: number
  distanceToSmaPct?: number
  bars: number
}

function relativeChange(first: number, last: number): number | undefined {
  return Number.isFinite(first) && first !== 0 && Number.isFinite(last)
    ? (last / first - 1) * 100
    : undefined
}

export function MarketScreenerPanel({
  cashInstruments,
  globalInstruments,
  dateIST,
  dateUTC,
  onSelect,
}: {
  cashInstruments: TrackedCashInstrument[]
  globalInstruments: GlobalMarketInstrument[]
  dateIST: string
  dateUTC: string
  onSelect: (candidate: Candidate) => void
}) {
  const [rows, setRows] = useState<ScanRow[]>([])
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('Scan a bounded watchlist across Indian indices, tracked instruments, crypto and global symbols.')
  const abortRef = useRef<AbortController | null>(null)

  async function scan() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setRows([])
    setStatus('Scanning current 5-minute data across the selected watchlist…')

    const candidates: Candidate[] = [
      { symbol: 'NIFTY', exchange: 'NSE', kind: 'INDEX', name: 'NIFTY 50', date: dateIST },
      { symbol: 'SENSEX', exchange: 'BSE', kind: 'INDEX', name: 'SENSEX', date: dateIST },
      ...cashInstruments.slice(0, 12).map(item => ({
        symbol: item.name,
        exchange: item.exchange,
        kind: item.kind === 'COMMODITY' ? 'COMMODITY' as const : 'STOCK' as const,
        name: item.name,
        date: dateIST,
      })),
      { symbol: 'BTCUSDT', exchange: 'BINANCE', kind: 'BTC', name: 'Bitcoin · Binance', date: dateUTC },
      ...globalInstruments.slice(0, 12).map(item => ({
        symbol: item.name,
        exchange: 'BIQUOTE',
        kind: 'GLOBAL' as const,
        name: item.description || item.name,
        date: dateUTC,
      })),
    ]

    const result: ScanRow[] = []
    let cursor = 0
    const workers = Array.from({ length: Math.min(3, candidates.length) }, async () => {
      while (!controller.signal.aborted) {
        const candidate = candidates[cursor++]
        if (!candidate) return
        try {
          const bars = candidate.kind === 'GLOBAL'
            ? await fetchBiquoteCandles(candidate.symbol, '5m', candidate.date, controller.signal)
            : candidate.kind === 'BTC'
              ? mapCryptoCandles(await fetchCryptoCandles('BINANCE', '5m', candidate.date, controller.signal))
              : mapUnderlyingCandles(await fetchUnderlyingCandles(candidate.symbol, '5m', candidate.date, controller.signal))
          if (bars.length < 2) continue
          const first = bars[0]!
          const last = bars[bars.length - 1]!
          const changePct = relativeChange(first.open, last.close)
          if (changePct === undefined) continue
          const metrics = calculateTechnicalMetrics(bars)
          result.push({
            ...candidate,
            last: last.close,
            changePct,
            rsi: metrics.rsi14,
            sma20: metrics.sma20,
            distanceToSmaPct: metrics.sma20 && metrics.sma20 !== 0
              ? (last.close / metrics.sma20 - 1) * 100
              : undefined,
            bars: bars.length,
          })
        } catch (error) {
          if (controller.signal.aborted) return
          // One missing provider/symbol must not cancel the other market scans.
        }
      }
    })

    try {
      await Promise.all(workers)
      if (controller.signal.aborted) return
      result.sort((a, b) => b.changePct - a.changePct)
      setRows(result)
      setStatus(result.length
        ? 'Compared ' + result.length + ' instruments. Relative change is measured from the first loaded 5-minute bar to the latest loaded close; it is not a full-session return.'
        : 'No usable data returned for this watchlist and date.')
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  return (
    <section className="market-screener-panel">
      <div className="market-screener-head">
        <div><span className="eyebrow">RELATIVE STRENGTH</span><h2>Cross-market screener</h2></div>
        <button type="button" onClick={scan} disabled={loading}>{loading ? 'Scanning…' : 'Scan watchlist'}</button>
      </div>
      {rows.length > 0 && (
        <div className="market-screener-table-wrap">
          <table className="market-screener-table">
            <thead><tr><th>Instrument</th><th>Market</th><th>Change</th><th>Last</th><th>RSI 14</th><th>vs SMA 20</th><th>Bars</th></tr></thead>
            <tbody>{rows.map(row => (
              <tr key={row.kind + ':' + row.exchange + ':' + row.symbol}>
                <td><button type="button" className="screener-symbol" onClick={() => onSelect(row)}>{row.symbol}</button></td>
                <td>{row.exchange}</td>
                <td className={row.changePct >= 0 ? 'positive-value' : 'negative-value'}>{row.changePct >= 0 ? '+' : ''}{row.changePct.toFixed(2)}%</td>
                <td>{row.last.toLocaleString('en-IN', { maximumFractionDigits: 4 })}</td>
                <td>{row.rsi === undefined ? '—' : row.rsi.toFixed(1)}</td>
                <td>{row.distanceToSmaPct === undefined ? '—' : (row.distanceToSmaPct >= 0 ? '+' : '') + row.distanceToSmaPct.toFixed(2) + '%'}</td>
                <td>{row.bars}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="market-screener-status" role="status">{status}</p>
      <p className="market-screener-note">Scans at most 27 configured symbols with three concurrent history requests. Global prices are Biquote indicative data, crypto is Binance spot, and the percentage is only the first-to-last change in the returned 5-minute window.</p>
    </section>
  )
}
