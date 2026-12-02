# Advanced Workstation Features

This document records the current advanced-analysis implementation and its data limits.

## Multi-chart linking and workspaces

The chart-grid link controls can independently link:

- Crosshair position
- Visible time range / viewport
- Symbol
- Interval / timeframe
- Chart type
- Drawings

Link groups and grid state are part of the existing workspace snapshot. Users can keep a multi-chart workspace with different symbols/timeframes and choose which channels are synchronised.

## Volume Profile, Market Profile and Footprint

### Volume Profile

TradeThesis uses the OpenAlgo Charts profile tier and calculates daily session profiles from the currently loaded OHLCV bars. The user controls the price-row size; the default is based on the selected market.

Important: the pinned profile algorithm distributes each candle's volume uniformly over the candle's high-low price buckets. This is an OHLCV approximation, not exchange trade-by-trade volume-at-price. The optional bar-direction buy/sell split is not bid/ask delta. Bars without valid volume do not contribute.

### Market Profile / TPO

Market Profile uses the intraday bar ranges and 30-minute TPO periods. NSE/BSE index and cash sessions use the library's India session preset. It can show POC, value area, initial balance, single prints, poor highs/lows and developing POC.

TPO describes time-at-price from the supplied bar ranges. It is not a reconstruction of individual executions.

### Footprint / bid-ask ladder

Footprint remains intentionally unavailable in this release. A truthful footprint requires trade-by-trade prices/sizes and a defensible aggressor-side classification (or equivalent bid/ask execution data). The current India candle store does not retain that trade tape, and the option chart source is sampled at roughly 30-second intervals. Building a footprint from those samples would invent order-flow detail that was never captured.

## Bar replay

Replay is provided by the pinned OpenAlgo Charts replay controller and runs against the active chart's currently loaded bars. The transport supports play/pause, single-bar stepping, seeking and 0.5x–10x speeds.

While a cell is in replay, TradeThesis suppresses incoming live bar writes for that specific grid cell. Stopping replay restores the live subscription. Replay does not change the database or request historical data beyond what is already loaded.

## Custom study formula language

Custom indicators are entered as a bounded, deterministic formula expression. The source is tokenised and parsed into an AST; arbitrary JavaScript, property access, and code evaluation are not supported.

Fields:

- open, high, low, close, volume
- hl2, hlc3, ohlc4

Functions:

- sma(source, length), ema(source, length), rsi(source, length), atr(length)
- highest(source, length), lowest(source, length)
- crossesAbove(a, b), crossesBelow(a, b)
- abs, min, max, sqrt, round, floor, ceil, log, nz

Arithmetic, comparison and boolean operators are supported. Formula length, token count, nesting and rolling windows are bounded. Custom study definitions are stored in the current browser's localStorage and are registered as native chart indicators when the workstation starts.

Example:

    crossesAbove(ema(close, 9), ema(close, 21))

## Strategy backtesting

The current research panel supports a first version of long-only backtesting with separate entry and exit expressions.

Execution assumptions:

1. Evaluate the signal at the close of a bar.
2. Fill at the next bar's open.
3. Apply configurable commission and slippage in basis points.
4. Size the position as a percentage of available equity.
5. Close an open position at the final loaded bar's close.

The result reports final capital, total return, max drawdown, trade count, profit factor and individual trades. It uses only the bars currently loaded in the chart. It is a research calculation, not an execution simulator: it does not model taxes, exchange/broker fees beyond the configured commission, funding, dividends, market impact, partial fills, order queue position or borrow costs. Option bars may be sampled observations rather than complete traded OHLC.

## Cross-market screener

The screener makes a bounded manual scan of up to 27 instruments: NIFTY, SENSEX, up to 12 configured Indian cash/MCX instruments, BTC/USDT on Binance, and up to 12 Biquote global symbols. It limits concurrency to three history requests and ranks the first loaded 5-minute bar to the latest returned close.

It displays last price, relative change, RSI 14 and distance from SMA 20. The displayed change is the returned 5-minute window's first-to-last change, not the full-session return. Market-data provenance remains distinct: Indian tick-built bars, Binance spot, and Biquote indicative prices/tick volume are not interchangeable.

## Server-side chart alerts

The Options Dashboard provides a dedicated persistent chart-alert rule store, separate from the existing options-chain alert engine.

Supported exchanges: NSE, BSE and MCX tick-built underlying instruments.

Supported metrics: close, volume, sma20, ema20, rsi14.

Supported conditions: above, below, crosses_above, crosses_below.

Rules support enable/pause, cooldowns (15–86,400 seconds), deletion and persistent trigger history. They are evaluated when CandleBuilder commits a new 1-minute candle, independent of whether the browser is open.

REST endpoints:

- GET /api/chart/alerts?symbol=NIFTY
- POST /api/chart/alerts
- PATCH /api/chart/alerts/{rule_id}
- DELETE /api/chart/alerts/{rule_id}
- GET /api/chart/alerts/history?symbol=NIFTY&after_id=0&limit=50

The chart UI polls trigger history every five seconds while open and can display browser notifications when permission is granted. The rule evaluation itself remains on the backend if the UI is closed. Browser notifications are not delivered while the UI is closed; external notification channels are not part of this chart-alert version.

Server-side evaluation does not yet cover option premium snapshots, Binance/OKX or Biquote, because those streams are not currently ingested as persistent backend chart-candle streams. Those markets retain the browser-local alert fallback.

## Verification boundary

CI covers TypeScript, unit tests, the production build, browser smoke tests, backend compilation and backend unit tests. It does not certify the user's copied SQLite database, Windows path configuration, broker subscription entitlements, real live market connectivity or all provider availability. Complete LOCAL_TEST_PLAN.md on the target workstation before relying on live data.
