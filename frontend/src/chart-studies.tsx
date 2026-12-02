import { useEffect, useState } from 'react'
import type { Bar, Chart } from 'openalgo-charts'
import {
  computeMarketProfile,
  computeVolumeProfileSessions,
  MarketProfile,
  TRADING_HOURS,
  VolumeProfile,
} from 'openalgo-charts/profile'

type MarketKind = 'INDEX' | 'STOCK' | 'COMMODITY' | 'GLOBAL' | 'BTC'

export function ChartStudiesPanel({
  chart,
  bars,
  revision,
  market,
  mode,
}: {
  chart?: Chart
  bars: readonly Bar[]
  revision: number
  market: MarketKind
  mode: 'underlying' | 'option'
}) {
  const [volumeEnabled, setVolumeEnabled] = useState(false)
  const [tpoEnabled, setTpoEnabled] = useState(false)
  const [tickSize, setTickSize] = useState(market === 'BTC' ? '1' : market === 'GLOBAL' ? '0.0001' : market === 'COMMODITY' ? '1' : '0.05')
  const [status, setStatus] = useState('Profiles are calculated from the currently loaded chart history.')

  useEffect(() => {
    if (!chart || !volumeEnabled) return
    const volumeBars = bars.filter(bar => typeof bar.volume === 'number' && Number.isFinite(bar.volume) && bar.volume >= 0)
    if (!volumeBars.length) {
      setStatus('Volume Profile unavailable: this feed does not provide traded volume for the loaded bars.')
      return
    }
    const step = Number(tickSize)
    if (!Number.isFinite(step) || step <= 0) {
      setStatus('Enter a positive price row size to calculate Volume Profile.')
      return
    }
    try {
      const result = computeVolumeProfileSessions(bars as Bar[], {
        tickSize: step,
        session: 'day',
        valueAreaPercent: 0.7,
        timezone: market === 'BTC' || market === 'GLOBAL' ? 'UTC' : 'Asia/Kolkata',
        // This is explicitly bar-direction estimation, never bid/ask delta.
        deltaFromBarDirection: true,
      })
      const primitive = new VolumeProfile(result, {
        displayMode: 'total',
        side: 'right',
        showPoc: true,
        showValueArea: true,
        highlightValueArea: true,
        showPocLabel: true,
        showValueAreaLabels: true,
      })
      chart.addPrimitive(primitive, chart.primaryPaneIndex())
      setStatus('Volume Profile uses OHLCV range allocation. It is approximate, not tick-by-tick volume at price.')
      return () => chart.removePrimitive(primitive)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to calculate Volume Profile')
    }
  }, [chart, volumeEnabled, revision, tickSize, market, bars])

  useEffect(() => {
    if (!chart || !tpoEnabled) return
    if (mode === 'option') {
      setStatus('Market Profile is disabled for sampled option premiums; use underlying or exchange candle data.')
      return
    }
    if (bars.length < 2) {
      setStatus('Load intraday bars before enabling Market Profile.')
      return
    }
    const step = Number(tickSize)
    if (!Number.isFinite(step) || step <= 0) {
      setStatus('Enter a positive price row size to calculate Market Profile.')
      return
    }
    try {
      const isIndiaSession = market === 'INDEX' || market === 'STOCK'
      const result = computeMarketProfile(bars as Bar[], {
        tickSize: step,
        rowTicks: 1,
        session: 'day',
        blockMinutes: 30,
        valueAreaPercent: 0.7,
        initialBalancePeriods: 2,
        ...(isIndiaSession ? { window: TRADING_HOURS.india } : {}),
        timezone: market === 'BTC' || market === 'GLOBAL' ? 'UTC' : 'Asia/Kolkata',
      })
      const primitive = new MarketProfile(result, {
        blockDisplay: 'compact',
        showPoc: true,
        showValueArea: true,
        showInitialBalance: true,
        showSinglePrints: true,
        showPoorHighLow: true,
        showDevelopingPoc: true,
      })
      chart.addPrimitive(primitive, chart.primaryPaneIndex())
      setStatus('Market Profile is calculated from intraday bar ranges and time periods, not individual trades.')
      return () => chart.removePrimitive(primitive)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to calculate Market Profile')
    }
  }, [chart, tpoEnabled, revision, tickSize, market, mode, bars])

  return (
    <section className="chart-studies-panel">
      <div className="chart-studies-panel__head">
        <div><span className="eyebrow">PRICE DISTRIBUTION</span><h2>Volume & market profile</h2></div>
        <label className="chart-study-tick">
          <span>Price row</span>
          <input type="number" min="0.00000001" step="any" value={tickSize} onChange={event => setTickSize(event.target.value)} />
        </label>
      </div>
      <div className="chart-study-options">
        <label className="chart-study-toggle">
          <input type="checkbox" checked={volumeEnabled} onChange={event => setVolumeEnabled(event.target.checked)} />
          <span><strong>Volume Profile</strong><small>POC · VAH · VAL · session histogram</small></span>
        </label>
        <label className="chart-study-toggle">
          <input type="checkbox" checked={tpoEnabled} onChange={event => setTpoEnabled(event.target.checked)} />
          <span><strong>Market Profile / TPO</strong><small>Time-at-price · initial balance · single prints</small></span>
        </label>
        <div className="chart-study-unavailable">
          <strong>Footprint / bid-ask ladder</strong>
          <small>Not yet enabled: the current data feeds do not deliver a trade-by-trade tape with aggressor-side classification. Candle volume or 30-second option snapshots cannot replace that data.</small>
        </div>
      </div>
      <p className="chart-studies-status" role="status">{status}</p>
      <p className="chart-studies-note">Profiles redraw from loaded history when the selected instrument or date changes. Volume Profile allocates each bar's volume across its high-low range; its buy/sell colouring must not be interpreted as true bid/ask delta.</p>
    </section>
  )
}
