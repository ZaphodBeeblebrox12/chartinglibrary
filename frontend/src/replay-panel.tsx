import { useEffect, useRef, useState } from 'react'
import { ReplayController, type Bar, type Chart, type ReplayState } from 'openalgo-charts'
import { setFeedReplayPaused } from './feed'

const SPEEDS = [0.5, 1, 2, 5, 10]

export function ReplayPanel({
  chart,
  bars,
  feedId,
}: {
  chart?: Chart
  bars: readonly Bar[]
  feedId: string
}) {
  const controller = useRef<ReplayController | null>(null)
  const offFrame = useRef<(() => void) | null>(null)
  const [state, setState] = useState<ReplayState | null>(null)
  const [speed, setSpeed] = useState(1)
  const [message, setMessage] = useState('Replay uses the currently loaded chart history. Live updates are paused while replay owns the chart.')

  function release() {
    offFrame.current?.()
    offFrame.current = null
    const current = controller.current
    controller.current = null
    current?.stop()
    if (feedId) setFeedReplayPaused(feedId, false)
    setState(null)
  }

  function start() {
    if (!chart || bars.length < 3 || !feedId) {
      setMessage('Load at least three bars before starting replay.')
      return
    }
    release()
    setFeedReplayPaused(feedId, true)
    try {
      const instance = new ReplayController(chart, {
        bars,
        startIndex: Math.max(0, bars.length - 50),
        barMs: 1000,
        speed,
      })
      controller.current = instance
      offFrame.current = chart.on('replay:frame', payload => {
        setState(payload as ReplayState)
      })
      setState(instance.state())
      setMessage('Replay active. Live chart updates are paused until you stop replay.')
    } catch (error) {
      setFeedReplayPaused(feedId, false)
      setMessage(error instanceof Error ? error.message : 'Unable to start replay')
    }
  }

  useEffect(() => () => release(), [chart, feedId])

  function togglePlay() {
    const current = controller.current
    if (!current) return
    const snapshot = current.state()
    if (snapshot.playing) current.pause()
    else current.play({ speed })
    setState(current.state())
  }

  function changeSpeed(next: number) {
    setSpeed(next)
    const current = controller.current
    if (current?.state().playing) {
      current.play({ speed: next })
      setState(current.state())
    }
  }

  const time = state?.bar?.time
  const stamp = time === undefined ? '—' : new Date(time * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })

  return (
    <section className="replay-panel">
      <div className="replay-panel__head">
        <div><span className="eyebrow">HISTORICAL SIMULATION</span><h2>Bar replay</h2></div>
        <span className={state ? 'replay-state is-active' : 'replay-state'}>{state ? (state.playing ? 'PLAYING' : 'PAUSED') : 'INACTIVE'}</span>
      </div>
      <div className="replay-controls">
        {!state ? (
          <button type="button" onClick={start} disabled={!chart || bars.length < 3}>Start replay</button>
        ) : (
          <>
            <button type="button" onClick={togglePlay}>{state.playing ? 'Pause' : 'Play'}</button>
            <button type="button" onClick={() => { controller.current?.stepBack(); setState(controller.current?.state() ?? null) }}>−1 bar</button>
            <button type="button" onClick={() => { controller.current?.step(); setState(controller.current?.state() ?? null) }}>+1 bar</button>
            <button type="button" className="replay-stop" onClick={release}>Stop & return live</button>
          </>
        )}
        <label>Speed
          <select value={speed} onChange={event => changeSpeed(Number(event.target.value))}>
            {SPEEDS.map(value => <option key={value} value={value}>{value}×</option>)}
          </select>
        </label>
        {state && <label className="replay-progress">
          <span>{state.index + 1} / {state.total}</span>
          <input type="range" min={0} max={Math.max(0, state.total - 1)} value={Math.max(0, state.index)}
            onChange={event => {
              controller.current?.seek(Number(event.target.value))
              setState(controller.current?.state() ?? null)
            }} />
        </label>}
      </div>
      <div className="replay-meta"><span>{stamp}</span><span>{state ? (state.playing ? 'Advancing historical bars' : 'Replay paused') : bars.length + ' bars available'}</span></div>
      <p className="replay-message" role="status">{message}</p>
    </section>
  )
}
