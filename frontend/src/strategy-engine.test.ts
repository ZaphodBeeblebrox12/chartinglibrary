import { describe, expect, it } from 'vitest'
import type { Bar } from 'openalgo-charts'
import { evaluateFormula, runLongOnlyBacktest } from './strategy-engine'

const bars: Bar[] = [
  { time: 60, open: 10, high: 11, low: 9, close: 10, volume: 100 },
  { time: 120, open: 10, high: 12, low: 10, close: 12, volume: 110 },
  { time: 180, open: 12, high: 13, low: 11, close: 12, volume: 120 },
  { time: 240, open: 12, high: 13, low: 10, close: 10, volume: 130 },
  { time: 300, open: 10, high: 11, low: 9, close: 9, volume: 140 },
]

describe('TradeThesis formula engine', () => {
  it('evaluates arithmetic and OHLC fields without code evaluation', () => {
    expect(evaluateFormula('(high + low) / 2', bars)).toEqual([10, 11, 12, 11.5, 10])
  })

  it('calculates moving averages with warmup gaps', () => {
    expect(evaluateFormula('sma(close, 3)', bars)).toEqual([null, null, 11.333333333333334, 11.333333333333334, 10.333333333333334])
  })

  it('evaluates crossover events as one-bar pulses', () => {
    expect(evaluateFormula('crossesAbove(close, sma(close, 2))', bars)).toEqual([0, 1, 0, 0, 0])
  })

  it('rejects unsupported fields and executable-code syntax', () => {
    expect(() => evaluateFormula('window.alert(1)', bars)).toThrow()
    expect(() => evaluateFormula('close[1]', bars)).toThrow()
    expect(() => evaluateFormula('unknown(close)', bars)).toThrow()
  })
})

describe('Long-only strategy backtest', () => {
  it('fills signals at the next bar open and accounts for costs', () => {
    const data: Bar[] = [
      { time: 60, open: 10, high: 10, low: 10, close: 10 },
      { time: 120, open: 10, high: 11, low: 10, close: 11 },
      { time: 180, open: 11, high: 12, low: 11, close: 12 },
      { time: 240, open: 12, high: 12, low: 11, close: 11 },
    ]
    const result = runLongOnlyBacktest(data, 'crossesAbove(close, 10)', 'crossesBelow(close, 11.5)', {
      initialCapital: 10000, positionPercent: 100, commissionBps: 10, slippageBps: 0,
    })
    expect(result.tradeCount).toBe(1)
    expect(result.trades[0]?.entryTime).toBe(180)
    expect(result.trades[0]?.exitTime).toBe(240)
    expect(result.finalCapital).toBeLessThan(10000)
  })
})
