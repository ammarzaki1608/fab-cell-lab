import type { ScanSnapshot, TagDecl, TagSnapshotValue } from '../station'

/**
 * What the SCADA station knows.
 *
 * A SCADA is not a controller: it does not close a loop and it does not see a
 * sensor. It reads the Tag Table, keeps a history of what it read, applies an
 * alarm catalogue, and remembers what the operator acknowledged. That is why
 * this module takes Snapshots and returns plain data — no Station, no
 * mechanisms, no field wiring. `scripts/check-layers.mjs` enforces the same rule
 * for the panel that renders it.
 */

export type AlarmPriority = 'critical' | 'high' | 'medium'

/** Rank for ordering: lower is louder. */
export const PRIORITY_RANK: Readonly<Record<AlarmPriority, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
}

/**
 * A Tag condition. Data, not a function: an alarm catalogue an engineer can read
 * in a table is one they can audit, and one the panel can explain.
 */
export interface AlarmDefinition {
  readonly id: string
  readonly tag: string
  /** `TRUE` for a BOOL; `above` / `below` compare a numeric Tag to `limit`. */
  readonly is: 'TRUE' | 'above' | 'below'
  readonly limit?: number
  readonly priority: AlarmPriority
  readonly message: string
}

/**
 * The alarm catalogue for this Cell. Every definition is a condition on a Tag a
 * Program or the Cell writes, and every message says what the operator should
 * look at — not "alarm 12".
 */
export const ALARMS: readonly AlarmDefinition[] = [
  {
    id: 'e-stop',
    tag: 'ES',
    is: 'TRUE',
    priority: 'critical',
    message: 'Emergency stop is latched. Motion is blocked until it is reset.',
  },
  {
    id: 'wafer-lost',
    tag: 'WaferLost',
    is: 'TRUE',
    priority: 'critical',
    message: 'A wafer left the blade: vacuum did not hold. Recover the wafer before running again.',
  },
  {
    id: 'pump-fault',
    tag: 'PumpFault',
    is: 'TRUE',
    priority: 'critical',
    message: 'Pump fault: the chamber is no longer being pumped.',
  },
  {
    id: 'robot-blocked',
    tag: 'RobotBlocked',
    is: 'TRUE',
    priority: 'high',
    message: 'Transfer blocked: the arm was commanded across a shut slit valve.',
  },
  {
    id: 'transfer-fault',
    tag: 'TransferFault',
    is: 'TRUE',
    priority: 'high',
    message: 'Wafer transfer sequence faulted.',
  },
  {
    id: 'vacuum-alarm',
    tag: 'VacuumAlarm',
    is: 'TRUE',
    priority: 'high',
    message: 'Wafer vacuum alarm: the gripper is not holding.',
  },
  {
    id: 'port-fault',
    tag: 'SequenceFault',
    is: 'TRUE',
    priority: 'high',
    message: 'Load port sequence faulted: a step did not confirm in time.',
  },
  {
    id: 'process-fault',
    tag: 'ProcessFault',
    is: 'TRUE',
    priority: 'high',
    message: 'Process fault latched: the chamber is not regulating.',
  },
  {
    id: 'tool-faulted',
    tag: 'Faulted',
    is: 'TRUE',
    priority: 'high',
    message: 'The tool reports itself faulted.',
  },
  {
    id: 'cross-slotted',
    tag: 'MapCross',
    is: 'TRUE',
    priority: 'medium',
    message: 'Carrier is cross-slotted: a wafer is sitting across two slots.',
  },
  {
    id: 'handoff-timeout',
    tag: 'HandoffTimeout',
    is: 'TRUE',
    priority: 'medium',
    message: 'E84 handoff timed out: the vehicle and the port stopped agreeing.',
  },
  {
    id: 'tool-sequence-fault',
    tag: 'ToolFault',
    is: 'TRUE',
    priority: 'critical',
    message: 'The bring-up sequence faulted: a wait ran out, a wafer was lost or the arm was blocked.',
  },
  {
    id: 'pressure-high',
    tag: 'PressureMbar',
    is: 'above',
    limit: 9,
    priority: 'medium',
    message: 'Chamber pressure reads near atmosphere. Check the gauge scale before you trust the loop.',
  },
]

/** The three states an alarm instance can be in, as an operator sees them. */
export type AlarmCondition = 'active-unacknowledged' | 'active-acknowledged' | 'cleared'

export interface AlarmInstance {
  readonly definition: AlarmDefinition
  /** The condition is true right now. */
  readonly active: boolean
  /** The operator has seen this occurrence. Meaningless once cleared. */
  readonly acknowledged: boolean
  /** Sim Time the condition became true, or null when it is clear. */
  readonly sinceMs: number | null
  readonly acknowledgedAtMs: number | null
}

export const conditionOf = (instance: Pick<AlarmInstance, 'active' | 'acknowledged'>): AlarmCondition =>
  !instance.active ? 'cleared' : instance.acknowledged ? 'active-acknowledged' : 'active-unacknowledged'

export type ScadaEventKind = 'alarm-raised' | 'alarm-acknowledged' | 'alarm-cleared' | 'e10'

export interface ScadaEvent {
  readonly simTimeMs: number
  readonly kind: ScadaEventKind
  readonly text: string
  readonly priority?: AlarmPriority
}

/** One sample of every numeric Tag, at one instant of Sim Time. */
export interface TrendSample {
  readonly simTimeMs: number
  readonly values: Readonly<Record<string, number>>
}

export interface E10Record {
  readonly current: number | null
  readonly sinceMs: number
  /** Milliseconds spent in each state name, accumulated from Sim Time. */
  readonly durationsMs: Readonly<Record<string, number>>
}

export interface ScadaState {
  readonly simTimeMs: number
  readonly alarms: readonly AlarmInstance[]
  readonly events: readonly ScadaEvent[]
  readonly samples: readonly TrendSample[]
  readonly e10: E10Record
}

/** How much Sim Time the trend pens cover — the buffer's whole purpose. */
export const TREND_WINDOW_MS = 60_000
/** One sample per 100 ms of Sim Time: ten points a second, as a trend server does. */
export const SAMPLE_INTERVAL_MS = 100
/** The event log keeps the most recent entries; older ones scroll off. */
export const EVENT_LIMIT = 200

const NO_E10: E10Record = { current: null, sinceMs: 0, durationsMs: {} }

const SIM_TIME = (snapshot: ScanSnapshot): number => snapshot.simTimeMs

export function createScadaState(): ScadaState {
  return {
    simTimeMs: 0,
    alarms: ALARMS.map((definition) => ({
      definition,
      active: false,
      acknowledged: false,
      sinceMs: null,
      acknowledgedAtMs: null,
    })),
    events: [],
    samples: [],
    e10: NO_E10,
  }
}

const holds = (definition: AlarmDefinition, values: Record<string, TagSnapshotValue>): boolean => {
  const value = values[definition.tag]
  if (value === undefined || Array.isArray(value)) return false
  if (definition.is === 'TRUE') return value === true
  if (typeof value !== 'number') return false
  return definition.is === 'above' ? value > (definition.limit ?? 0) : value < (definition.limit ?? 0)
}

const numbersOnly = (values: Record<string, TagSnapshotValue>): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'number') out[name] = value
  }
  return out
}

const stateNameAt = (tags: readonly TagDecl[], value: number): string | null => {
  const tag = tags.find((candidate) => candidate.name === 'E10State')
  if (!tag || !tag.enum) return null
  return tag.enum[Math.round(value)] ?? null
}

/**
 * Fold one Snapshot into the SCADA's memory.
 *
 * Pure and cheap: the panel calls this on every Snapshot the Worker reports, so
 * everything here is either O(alarms) or O(tags). A Snapshot whose Sim Time went
 * backwards means the Station was reset or a new Program started at Scan 0 —
 * history from a different run is not history, so it is dropped.
 */
export function record(previous: ScadaState, snapshot: ScanSnapshot, tags: readonly TagDecl[]): ScadaState {
  const now = SIM_TIME(snapshot)
  const base = now < previous.simTimeMs ? createScadaState() : previous
  const values = snapshot.values
  const events: ScadaEvent[] = []

  const alarms = base.alarms.map((instance): AlarmInstance => {
    const { definition } = instance
    const active = holds(definition, values)
    if (active && !instance.active) {
      events.push({ simTimeMs: now, kind: 'alarm-raised', text: definition.message, priority: definition.priority })
      return { definition, active: true, acknowledged: false, sinceMs: now, acknowledgedAtMs: null }
    }
    if (!active && instance.active) {
      events.push({ simTimeMs: now, kind: 'alarm-cleared', text: definition.message, priority: definition.priority })
      return { definition, active: false, acknowledged: false, sinceMs: null, acknowledgedAtMs: null }
    }
    return instance
  })

  // E10 accounting: the timeline is just the time each state was held, summed
  // from Sim Time, so it stays right at any clock speed.
  let e10 = base.e10
  const rawState = values.E10State
  if (typeof rawState === 'number') {
    const state = Math.round(rawState)
    const name = stateNameAt(tags, state)
    if (e10.current === null) {
      e10 = { current: state, sinceMs: now, durationsMs: { ...e10.durationsMs, ...(name ? { [name]: 0 } : {}) } }
    } else if (e10.current !== state) {
      const previousName = stateNameAt(tags, e10.current)
      const held = Math.max(0, now - e10.sinceMs)
      const durationsMs: Record<string, number> = { ...e10.durationsMs }
      if (previousName) durationsMs[previousName] = (durationsMs[previousName] ?? 0) + held
      if (name) durationsMs[name] = durationsMs[name] ?? 0
      const from = previousName ?? String(e10.current)
      const to = name ?? String(state)
      events.push({ simTimeMs: now, kind: 'e10', text: `E10 state ${from} → ${to}` })
      e10 = { current: state, sinceMs: now, durationsMs }
    }
  }

  // Trend sampling: keep the buffer to TREND_WINDOW_MS of Sim Time. The newest
  // sample is replaced rather than duplicated when the clock has not moved.
  let samples = base.samples
  const last = samples[samples.length - 1]
  if (last === undefined || now - last.simTimeMs >= SAMPLE_INTERVAL_MS || now < last.simTimeMs) {
    samples = [...samples, { simTimeMs: now, values: numbersOnly(values) }].filter(
      (sample) => now - sample.simTimeMs < TREND_WINDOW_MS,
    )
  }

  const allEvents = events.length === 0 ? base.events : [...base.events, ...events].slice(-EVENT_LIMIT)

  return { simTimeMs: now, alarms, events: allEvents, samples, e10 }
}

/** Acknowledge one alarm, or every active one. Acknowledging changes no Tag. */
export function acknowledge(state: ScadaState, id: string | 'ALL', simTimeMs: number): ScadaState {
  const events: ScadaEvent[] = []
  const alarms = state.alarms.map((instance): AlarmInstance => {
    if (!instance.active || instance.acknowledged) return instance
    if (id !== 'ALL' && instance.definition.id !== id) return instance
    events.push({
      simTimeMs,
      kind: 'alarm-acknowledged',
      text: instance.definition.message,
      priority: instance.definition.priority,
    })
    return { ...instance, acknowledged: true, acknowledgedAtMs: simTimeMs }
  })
  if (events.length === 0) return state
  return { ...state, alarms, events: [...state.events, ...events].slice(-EVENT_LIMIT) }
}

/** Active alarms, loudest first, then oldest first. */
export function activeAlarms(state: ScadaState): readonly AlarmInstance[] {
  return state.alarms
    .filter((instance) => instance.active)
    .sort(
      (left, right) =>
        PRIORITY_RANK[left.definition.priority] - PRIORITY_RANK[right.definition.priority] ||
        (left.sinceMs ?? 0) - (right.sinceMs ?? 0),
    )
}

export const unacknowledged = (state: ScadaState): readonly AlarmInstance[] =>
  activeAlarms(state).filter((instance) => !instance.acknowledged)

/** The numeric Tags a pen may show: not hidden, not an array, not an enum. */
export function numericTags(tags: readonly TagDecl[]): readonly string[] {
  return tags
    .filter((tag) => tag.hidden !== true && tag.arrayLength === undefined && tag.enum === undefined)
    .filter((tag) => tag.type === 'REAL' || tag.type === 'INT' || tag.type === 'DINT')
    .map((tag) => tag.name)
}

export interface TrendPoint {
  readonly simTimeMs: number
  readonly value: number
}

/** One pen's history inside the window ending at `now`. */
export function trendSeries(state: ScadaState, tag: string): readonly TrendPoint[] {
  const from = state.simTimeMs - TREND_WINDOW_MS
  const out: TrendPoint[] = []
  for (const sample of state.samples) {
    if (sample.simTimeMs < from) continue
    const value = sample.values[tag]
    if (value === undefined) continue
    out.push({ simTimeMs: sample.simTimeMs, value })
  }
  return out
}

export interface E10Slice {
  readonly name: string
  readonly ms: number
  readonly share: number
}

/**
 * The E10 timeline: how long the tool has spent in each state. The current
 * state's time so far is included, so the bar moves while the tool sits still.
 */
export function e10Timeline(state: ScadaState, tags: readonly TagDecl[]): readonly E10Slice[] {
  const tag = tags.find((candidate) => candidate.name === 'E10State')
  if (!tag || !tag.enum) return []
  const durations: Record<string, number> = { ...state.e10.durationsMs }
  if (state.e10.current !== null) {
    const currentName = tag.enum[state.e10.current]
    if (currentName) durations[currentName] = (durations[currentName] ?? 0) + Math.max(0, state.simTimeMs - state.e10.sinceMs)
  }
  const total = Object.values(durations).reduce((sum, ms) => sum + ms, 0)
  return tag.enum.map((name) => {
    const ms = durations[name] ?? 0
    return { name, ms, share: total > 0 ? ms / total : 0 }
  })
}

export const formatSimTime = (ms: number): string => `${(ms / 1000).toFixed(2)} s`
