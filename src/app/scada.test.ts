import { describe, expect, it } from 'vitest'
import { efemCell } from '../station'
import type { ScanSnapshot, TagSnapshotValue } from '../station'
import {
  acknowledge,
  activeAlarms,
  ALARMS,
  createScadaState,
  e10Timeline,
  EVENT_LIMIT,
  numericTags,
  record,
  SAMPLE_INTERVAL_MS,
  TREND_WINDOW_MS,
  trendSeries,
  unacknowledged,
} from './scada'

/**
 * The SCADA is a supervisor: it reads Tags, keeps history and remembers what an
 * operator acknowledged. These tests feed it Snapshots and nothing else, which
 * is the same constraint the running panel is under.
 */

const tags = efemCell.tags

const snapshot = (simTimeMs: number, values: Record<string, TagSnapshotValue> = {}): ScanSnapshot => ({
  scan: Math.round(simTimeMs / 10),
  simTimeMs,
  values,
  lastWriter: {},
  instances: {},
})

const idle = (simTimeMs: number): ScanSnapshot => snapshot(simTimeMs, { E10State: 4 })

const run = (
  from: ReturnType<typeof createScadaState>,
  shots: readonly ScanSnapshot[],
): ReturnType<typeof createScadaState> => shots.reduce((state, shot) => record(state, shot, tags), from)

describe('SCADA: the alarm catalogue', () => {
  it('is data, and every entry names a Tag this Cell declares', () => {
    const names = new Set(tags.map((tag) => tag.name))
    for (const alarm of ALARMS) {
      expect(names.has(alarm.tag), `${alarm.id} watches ${alarm.tag}`).toBe(true)
      expect(alarm.message.length).toBeGreaterThan(10)
    }
    expect(new Set(ALARMS.map((alarm) => alarm.id)).size).toBe(ALARMS.length)
  })

  it('starts quiet: every alarm is cleared', () => {
    const state = createScadaState()
    expect(activeAlarms(state)).toEqual([])
    expect(state.alarms.every((instance) => !instance.active && !instance.acknowledged)).toBe(true)
  })

  it('does not invent an alarm for a Tag this Lab does not have', () => {
    // Lab 1 has no pump: PumpFault is absent, and absent is not "faulted".
    const state = run(createScadaState(), [snapshot(0, { E10State: 4 }), snapshot(10, { E10State: 4 })])
    expect(activeAlarms(state)).toEqual([])
  })
})

describe('SCADA: alarm state', () => {
  it('raises an alarm when its condition becomes true, and logs it once', () => {
    const state = run(createScadaState(), [
      idle(0),
      snapshot(1000, { E10State: 4, PumpFault: true }),
      snapshot(2000, { E10State: 4, PumpFault: true }),
    ])
    const active = activeAlarms(state)
    expect(active).toHaveLength(1)
    expect(active[0].definition.id).toBe('pump-fault')
    expect(active[0].sinceMs).toBe(1000)
    expect(state.events.filter((event) => event.kind === 'alarm-raised')).toHaveLength(1)
  })

  it('acknowledges an alarm without changing any Tag, and says so in the event log', () => {
    const raised = run(createScadaState(), [snapshot(1000, { E10State: 4, PumpFault: true })])
    const acked = acknowledge(raised, 'pump-fault', 1500)
    expect(acked.alarms.find((instance) => instance.definition.id === 'pump-fault')?.acknowledged).toBe(true)
    expect(acked.alarms.find((instance) => instance.definition.id === 'pump-fault')?.acknowledgedAtMs).toBe(1500)
    expect(unacknowledged(acked)).toEqual([])
    const event = acked.events[acked.events.length - 1]
    expect(event.kind).toBe('alarm-acknowledged')
    expect(event.simTimeMs).toBe(1500)
    // Acknowledging twice is not an event.
    expect(acknowledge(acked, 'pump-fault', 1600)).toBe(acked)
  })

  it('acknowledges everything with ALL, but only what is active and unacknowledged', () => {
    const state = run(createScadaState(), [
      snapshot(1000, { E10State: 4, PumpFault: true, ES: true, MapCross: true }),
    ])
    expect(unacknowledged(state)).toHaveLength(3)
    const acked = acknowledge(state, 'ALL', 1200)
    expect(unacknowledged(acked)).toEqual([])
    expect(acked.events.filter((event) => event.kind === 'alarm-acknowledged')).toHaveLength(3)
  })

  it('clears an alarm when the condition goes away, and re-raises it unacknowledged', () => {
    const raised = run(createScadaState(), [snapshot(1000, { E10State: 4, PumpFault: true })])
    const acked = acknowledge(raised, 'pump-fault', 1100)
    const cleared = record(acked, snapshot(2000, { E10State: 4, PumpFault: false }), tags)
    expect(activeAlarms(cleared)).toEqual([])
    expect(cleared.events[cleared.events.length - 1].kind).toBe('alarm-cleared')

    const again = record(cleared, snapshot(3000, { E10State: 4, PumpFault: true }), tags)
    const instance = again.alarms.find((alarm) => alarm.definition.id === 'pump-fault')
    expect(instance?.active).toBe(true)
    expect(instance?.acknowledged).toBe(false)
    expect(instance?.sinceMs).toBe(3000)
  })

  it('orders active alarms by priority: critical first, then the oldest', () => {
    const state = run(createScadaState(), [
      snapshot(1000, { E10State: 4, MapCross: true }),
      snapshot(2000, { E10State: 4, MapCross: true, RobotBlocked: true }),
      snapshot(3000, { E10State: 4, MapCross: true, RobotBlocked: true, ES: true }),
    ])
    expect(activeAlarms(state).map((alarm) => alarm.definition.id)).toEqual(['e-stop', 'robot-blocked', 'cross-slotted'])
  })

  it('compares a numeric Tag to its limit', () => {
    const quiet = run(createScadaState(), [snapshot(0, { E10State: 4, PressureMbar: 8.9 })])
    expect(activeAlarms(quiet)).toEqual([])
    const loud = run(createScadaState(), [snapshot(0, { E10State: 4, PressureMbar: 9.1 })])
    expect(activeAlarms(loud).map((alarm) => alarm.definition.id)).toEqual(['pressure-high'])
  })
})

describe('SCADA: the trend ring buffer', () => {
  it('samples every 100 ms of Sim Time and no faster', () => {
    const state = run(createScadaState(), [
      snapshot(0, { E10State: 4, PressureMbar: 1 }),
      snapshot(50, { E10State: 4, PressureMbar: 2 }),
      snapshot(100, { E10State: 4, PressureMbar: 3 }),
      snapshot(150, { E10State: 4, PressureMbar: 4 }),
    ])
    expect(state.samples.map((sample) => sample.simTimeMs)).toEqual([0, 100])
    expect(state.samples[1].values.PressureMbar).toBe(3)
  })

  it('holds one minute of Sim Time and forgets what is older', () => {
    const shots: ScanSnapshot[] = []
    for (let ms = 0; ms <= TREND_WINDOW_MS + 5_000; ms += SAMPLE_INTERVAL_MS) {
      shots.push(snapshot(ms, { E10State: 4, PressureMbar: ms / 1000 }))
    }
    const state = run(createScadaState(), shots)
    expect(state.samples.length).toBe(TREND_WINDOW_MS / SAMPLE_INTERVAL_MS)
    expect(state.samples[0].simTimeMs).toBeGreaterThanOrEqual(5_000)
    const series = trendSeries(state, 'PressureMbar')
    expect(series.length).toBe(state.samples.length)
    expect(series[series.length - 1].value).toBeCloseTo(state.simTimeMs / 1000)
  })

  it('only holds numbers, so a pen cannot be pointed at a bit or an array', () => {
    const state = run(createScadaState(), [snapshot(0, { E10State: 4, ES: true, SlotMap: [true, false] })])
    expect(state.samples[0].values.ES).toBeUndefined()
    expect(state.samples[0].values.SlotMap).toBeUndefined()
    expect(state.samples[0].values.E10State).toBe(4)
  })

  it('offers every visible numeric Tag and nothing else as a pen', () => {
    const names = numericTags(tags)
    expect(names).toContain('PressureMbar')
    expect(names).toContain('PressureRaw')
    expect(names).not.toContain('ChamberPressure') // hidden: the simulator's own record
    expect(names).not.toContain('SlotMap') // an array, not a number
    expect(names).not.toContain('E10State') // an enumeration, not a measurement
    expect(names).not.toContain('ES') // a bit
  })

  it('drops its history when Sim Time goes backwards, because that is a new run', () => {
    const state = run(createScadaState(), [
      snapshot(5000, { E10State: 4, PressureMbar: 6 }),
      snapshot(5100, { E10State: 4, PressureMbar: 5 }),
    ])
    expect(state.samples).toHaveLength(2)
    const restarted = record(state, snapshot(0, { E10State: 4 }), tags)
    expect(restarted.samples).toHaveLength(1)
    expect(restarted.events).toEqual([])
    expect(restarted.simTimeMs).toBe(0)
  })
})

describe('SCADA: the E10 timeline', () => {
  it('accumulates the time each state was held, including the state it is in now', () => {
    let state = run(createScadaState(), [snapshot(0, { E10State: 4 })]) // Standby
    state = record(state, snapshot(2000, { E10State: 4 }), tags)
    state = record(state, snapshot(3000, { E10State: 5 }), tags) // Productive
    state = record(state, snapshot(5000, { E10State: 5 }), tags)

    const slices = e10Timeline(state, tags)
    const byName = Object.fromEntries(slices.map((slice) => [slice.name, slice]))
    expect(byName.Standby.ms).toBe(3000)
    expect(byName.Productive.ms).toBe(2000)
    expect(byName.Standby.share).toBeCloseTo(0.6)
    expect(byName.Productive.share).toBeCloseTo(0.4)
    expect(byName.Engineering.ms).toBe(0)
  })

  it('logs a state change as an event at the Sim Time it happened', () => {
    const state = run(createScadaState(), [
      snapshot(0, { E10State: 4 }),
      snapshot(3000, { E10State: 5 }),
    ])
    const event = state.events.find((entry) => entry.kind === 'e10')
    expect(event?.simTimeMs).toBe(3000)
    expect(event?.text).toContain('Standby')
    expect(event?.text).toContain('Productive')
  })

  it('has no timeline for a Cell with no E10 state', () => {
    const withoutState = tags.filter((tag) => tag.name !== 'E10State')
    const state = run(createScadaState(), [snapshot(0), snapshot(2000)])
    expect(e10Timeline(state, withoutState)).toEqual([])
  })
})

describe('SCADA: the event log', () => {
  it('keeps the newest entries and drops the rest', () => {
    const shots: ScanSnapshot[] = []
    for (let index = 0; index < EVENT_LIMIT + 50; index += 1) {
      shots.push(snapshot(index * 1000, { E10State: index % 2 === 0 ? 4 : 5 }))
    }
    const state = run(createScadaState(), shots)
    expect(state.events).toHaveLength(EVENT_LIMIT)
    expect(state.events[state.events.length - 1].simTimeMs).toBe((EVENT_LIMIT + 49) * 1000)
  })

  it('never mutates the state it was given', () => {
    const before = run(createScadaState(), [snapshot(0, { E10State: 4, PumpFault: true })])
    const frozen = JSON.stringify(before)
    record(before, snapshot(1000, { E10State: 5, PumpFault: false }), tags)
    acknowledge(before, 'ALL', 1200)
    expect(JSON.stringify(before)).toBe(frozen)
  })
})
