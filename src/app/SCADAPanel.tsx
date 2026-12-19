import { useMemo, useState } from 'react'
import type { TagDecl } from '../station'
import {
  activeAlarms,
  conditionOf,
  e10Timeline,
  formatSimTime,
  numericTags,
  TREND_WINDOW_MS,
  trendSeries,
  type AlarmInstance,
  type AlarmPriority,
  type ScadaEvent,
  type ScadaState,
  type TrendPoint,
} from './scada'

/**
 * The SCADA tab: alarms, trends, the event log and the E10 timeline.
 *
 * Everything on this screen is a view of `ScadaState` — Tag values it read, an
 * alarm catalogue and what the operator acknowledged. It owns no Tag and it
 * cannot command anything, which is the whole difference between a supervisory
 * station and a controller.
 */

const PEN_COLOURS = ['#58a6ff', '#f0883e'] as const

const STATE_COLOURS: Readonly<Record<string, string>> = {
  Productive: '#4ade80',
  Standby: '#58a6ff',
  UnscheduledDowntime: '#f87171',
  ScheduledDowntime: '#f0b429',
  Engineering: '#d2a8ff',
  NonScheduled: '#6e7681',
}

const PRIORITY_LABEL: Readonly<Record<AlarmPriority, string>> = {
  critical: 'CRITICAL',
  high: 'HIGH',
  medium: 'MEDIUM',
}

const KIND_LABEL: Readonly<Record<ScadaEvent['kind'], string>> = {
  'alarm-raised': 'ALARM',
  'alarm-acknowledged': 'ACK',
  'alarm-cleared': 'CLEAR',
  e10: 'E10',
}

const WIDTH = 320
const HEIGHT = 110

interface Scale {
  readonly min: number
  readonly max: number
}

interface PenData {
  readonly label: string
  readonly colour: string
  readonly series: readonly TrendPoint[]
  readonly path: string | null
  readonly scale: Scale | null
  readonly latest: TrendPoint | undefined
}

/**
 * One pen: its own y-scale, since two Tags rarely share a range, and the same
 * x-axis, since they share a clock.
 */
function buildPen(label: string, colour: string, series: readonly TrendPoint[], now: number): PenData {
  const latest = series[series.length - 1]
  if (series.length === 0) return { label, colour, series, path: null, scale: null, latest }

  let min = Infinity
  let max = -Infinity
  for (const point of series) {
    if (point.value < min) min = point.value
    if (point.value > max) max = point.value
  }
  const pad = 6
  const span = max - min
  const y = (value: number) => (span === 0 ? HEIGHT / 2 : HEIGHT - pad - ((value - min) / span) * (HEIGHT - pad * 2))
  const from = now - TREND_WINDOW_MS
  const path = series
    .map((point, index) => {
      const x = ((point.simTimeMs - from) / TREND_WINDOW_MS) * WIDTH
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y(point.value).toFixed(1)}`
    })
    .join(' ')
  return { label, colour, series, path, scale: { min, max }, latest }
}

interface PenLegendProps {
  readonly pen: PenData
  readonly name: string
  readonly value: string
  readonly onChange: (name: string) => void
  readonly options: readonly string[]
}

function PenLegend({ pen, name, value, onChange, options }: PenLegendProps) {
  return (
    <div className="scada__pen">
      <label>
        <span className="scada__pen-dot" style={{ background: pen.colour }} />
        <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={`Trend pen ${name}`}>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <span className="scada__pen-value" data-pen={name}>
        {pen.latest === undefined ? '—' : pen.latest.value.toFixed(3)}
      </span>
      {pen.scale && (
        <span className="scada__pen-range">
          {pen.scale.min.toFixed(2)} … {pen.scale.max.toFixed(2)}
        </span>
      )}
    </div>
  )
}

function AlarmRow({ instance, onAck }: { readonly instance: AlarmInstance; readonly onAck: (id: string) => void }) {
  const condition = conditionOf(instance)
  return (
    <li className={`scada__alarm scada__alarm--${instance.definition.priority} scada__alarm--${condition}`}>
      <span className="scada__alarm-priority">{PRIORITY_LABEL[instance.definition.priority]}</span>
      <span className="scada__alarm-text">
        <strong>{instance.definition.tag}</strong> {instance.definition.message}
      </span>
      <span className="scada__alarm-when">
        {instance.sinceMs === null ? '' : `${formatSimTime(instance.sinceMs)} sim`}
      </span>
      {condition === 'active-unacknowledged' ? (
        <button onClick={() => onAck(instance.definition.id)}>Acknowledge</button>
      ) : (
        <span className="scada__alarm-acked">ack</span>
      )}
    </li>
  )
}

export interface ScadaPanelProps {
  readonly tags: readonly TagDecl[]
  readonly scada: ScadaState
  readonly onAck: (id: string) => void
}

export function SCADAPanel({ tags, scada, onAck }: ScadaPanelProps) {
  const numeric = useMemo(() => numericTags(tags), [tags])
  const [penA, setPenA] = useState('PressureMbar')
  const [penB, setPenB] = useState('ThrottlePosition')
  const nameA = numeric.includes(penA) ? penA : (numeric[0] ?? '')
  const nameB = numeric.includes(penB) ? penB : (numeric[1] ?? numeric[0] ?? '')

  const active = activeAlarms(scada)
  const unacked = active.filter((instance) => !instance.acknowledged)
  const timeline = e10Timeline(scada, tags)

  const penAData = buildPen(nameA, PEN_COLOURS[0], trendSeries(scada, nameA), scada.simTimeMs)
  const penBData = buildPen(nameB, PEN_COLOURS[1], trendSeries(scada, nameB), scada.simTimeMs)

  return (
    <div className="scada">
      <div className="scada__head">
        <h2>SCADA</h2>
        <span className="scada__clock">{formatSimTime(scada.simTimeMs)} sim</span>
      </div>

      <h3>Alarms</h3>
      {active.length === 0 ? (
        <p className="scada__quiet">No active alarms.</p>
      ) : (
        <ul className="scada__alarms">
          {active.map((instance) => (
            <AlarmRow key={instance.definition.id} instance={instance} onAck={onAck} />
          ))}
        </ul>
      )}
      {unacked.length > 0 && (
        <button className="scada__ack-all" onClick={() => onAck('ALL')}>
          Acknowledge all ({unacked.length})
        </button>
      )}

      <h3>Trends · last {TREND_WINDOW_MS / 1000} s of Sim Time</h3>
      <div className="scada__pens">
        <PenLegend pen={penAData} name="A" value={nameA} onChange={setPenA} options={numeric} />
        <PenLegend pen={penBData} name="B" value={nameB} onChange={setPenB} options={numeric} />
      </div>
      <div className="scada__chart">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label="Trend chart">
          <line
            x1="0"
            y1={HEIGHT - 0.5}
            x2={WIDTH}
            y2={HEIGHT - 0.5}
            className="scada__axis"
            vectorEffect="non-scaling-stroke"
          />
          {[penAData, penBData].map(
            (pen) =>
              pen.path && (
                <path
                  key={pen.label}
                  d={pen.path}
                  fill="none"
                  stroke={pen.colour}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              ),
          )}
        </svg>
        <div className="scada__axis-labels">
          <span>−{TREND_WINDOW_MS / 1000} s</span>
          <span>now</span>
        </div>
      </div>

      {timeline.length > 0 && (
        <>
          <h3>E10 timeline</h3>
          <div className="scada__timeline" role="img" aria-label="E10 state timeline">
            {timeline.map((slice) => (
              <span
                key={slice.name}
                className="scada__timeline-slice"
                style={{
                  width: `${(slice.share * 100).toFixed(2)}%`,
                  background: STATE_COLOURS[slice.name] ?? '#8b949e',
                }}
                title={`${slice.name} ${(slice.ms / 1000).toFixed(1)} s`}
              />
            ))}
          </div>
          <table className="scada__durations">
            <tbody>
              {timeline.map((slice) => (
                <tr key={slice.name}>
                  <td>
                    <span
                      className="scada__swatch"
                      style={{ background: STATE_COLOURS[slice.name] ?? '#8b949e' }}
                    />
                    {slice.name}
                  </td>
                  <td className="scada__duration-value">{(slice.ms / 1000).toFixed(1)} s</td>
                  <td className="scada__duration-share">{(slice.share * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>Event log</h3>
      {scada.events.length === 0 ? (
        <p className="scada__quiet">Nothing has happened yet.</p>
      ) : (
        <ol className="scada__events">
          {[...scada.events].reverse().map((event, index) => (
            <li key={`${event.simTimeMs}-${index}`} className={`scada__event scada__event--${event.kind}`}>
              <span className="scada__event-time">{formatSimTime(event.simTimeMs)}</span>
              <span className="scada__event-kind">{KIND_LABEL[event.kind]}</span>
              <span className="scada__event-text">{event.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
