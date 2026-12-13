import type { FbType, ScalarType, TagValue } from '../types'

export interface FbSpec {
  /** Parameters the caller can set, by IEC name. */
  readonly params: Readonly<Record<string, ScalarType>>
  /** Everything readable on the instance, parameters included. */
  readonly members: Readonly<Record<string, ScalarType>>
  /**
   * Members that do not start at zero. A controller's output range is 0–100 %
   * before anyone sets it, and a block whose limits defaulted to 0 would clamp
   * every output to nothing on the first Scan.
   */
  readonly defaults?: Readonly<Record<string, TagValue>>
}

const timerSpec: FbSpec = {
  params: { IN: 'BOOL', PT: 'TIME' },
  members: { IN: 'BOOL', PT: 'TIME', Q: 'BOOL', ET: 'TIME' },
}

const edgeSpec: FbSpec = {
  params: { CLK: 'BOOL' },
  members: { CLK: 'BOOL', Q: 'BOOL' },
}

/**
 * A PID controller, in the shape the IEC standard library gives it: `IN` is the
 * measurement, `SETP` the setpoint, and the output is in the caller's units.
 *
 * Two things about it are worth knowing before using it:
 *
 * - `REV` decides which way the loop acts. Direct (`REV := FALSE`) means the
 *   output rises when the measurement falls below the setpoint, which is a
 *   heater or a fill valve. Reverse (`REV := TRUE`) means the output rises when
 *   the measurement is *above* the setpoint, which is a cooling valve or a
 *   throttle on a pump. Wiring the right sign into the block is a programming
 *   decision; wiring it into the field is a maintenance decision.
 * - The derivative acts on the measurement, not on the error, so a setpoint
 *   change does not kick the output with a spike.
 */
const pidSpec: FbSpec = {
  params: {
    IN: 'REAL',
    SETP: 'REAL',
    KP: 'REAL',
    TI: 'REAL',
    TD: 'REAL',
    OUT_MIN: 'REAL',
    OUT_MAX: 'REAL',
    MAN: 'BOOL',
    MAN_OUT: 'REAL',
    REV: 'BOOL',
  },
  members: {
    IN: 'REAL',
    SETP: 'REAL',
    KP: 'REAL',
    TI: 'REAL',
    TD: 'REAL',
    OUT_MIN: 'REAL',
    OUT_MAX: 'REAL',
    MAN: 'BOOL',
    MAN_OUT: 'REAL',
    REV: 'BOOL',
    /** The controller's output, clamped to OUT_MIN..OUT_MAX. */
    OUT: 'REAL',
    /** The error the output was computed from, in engineering units. */
    ERR: 'REAL',
    /** The three terms, so a learner can see which one is doing the work. */
    TERM_P: 'REAL',
    TERM_I: 'REAL',
    TERM_D: 'REAL',
    /** The unclamped sum was outside the limits: the loop is at a stop. */
    SAT: 'BOOL',
  },
  defaults: { KP: 1, TI: 0, TD: 0, OUT_MIN: 0, OUT_MAX: 100 },
}

export const FB_SPECS: Readonly<Record<FbType, FbSpec>> = {
  TON: timerSpec,
  TOF: timerSpec,
  TP: timerSpec,
  'R_TRIG': edgeSpec,
  'F_TRIG': edgeSpec,
  CTU: {
    params: { CU: 'BOOL', R: 'BOOL', PV: 'INT' },
    members: { CU: 'BOOL', R: 'BOOL', PV: 'INT', Q: 'BOOL', CV: 'INT' },
  },
  CTD: {
    params: { CD: 'BOOL', LD: 'BOOL', PV: 'INT' },
    members: { CD: 'BOOL', LD: 'BOOL', PV: 'INT', Q: 'BOOL', CV: 'INT' },
  },
  SR: { params: { S1: 'BOOL', R: 'BOOL' }, members: { S1: 'BOOL', R: 'BOOL', Q1: 'BOOL' } },
  RS: { params: { S: 'BOOL', R1: 'BOOL' }, members: { S: 'BOOL', R1: 'BOOL', Q1: 'BOOL' } },
  PID: pidSpec,
}

/**
 * Instance state. It lives as long as the Program is loaded, which is exactly
 * what makes two instances independent and makes a timer remember its start.
 */
export interface FbState {
  readonly fbType: FbType
  readonly values: Record<string, TagValue>
  readonly memory: Record<string, number>
}

export function createFbState(fbType: FbType): FbState {
  const values: Record<string, TagValue> = {}
  const spec = FB_SPECS[fbType]
  for (const [name, type] of Object.entries(spec.members)) {
    values[name] = spec.defaults?.[name] ?? (type === 'BOOL' ? false : 0)
  }
  return { fbType, values, memory: {} }
}

export function readMember(state: FbState, member: string): TagValue {
  return state.values[member] ?? false
}

/**
 * One execution of a block. Semantics follow IEC 61131-3 part 2 / MATIEC:
 * a timer measures in Sim Time, so a slowed clock slows the timer visibly,
 * and an edge trigger is true for exactly the Single Scan after the edge.
 */
export function executeFb(state: FbState, deltaMs: number): void {
  const v = state.values
  const m = state.memory
  const bool = (name: string): boolean => v[name] === true
  const num = (name: string): number => (typeof v[name] === 'number' ? (v[name] as number) : 0)

  switch (state.fbType) {
    case 'TON': {
      const pt = num('PT')
      if (bool('IN')) {
        const elapsed = Math.min(m.elapsed === undefined ? deltaMs : m.elapsed + deltaMs, pt)
        m.elapsed = elapsed
        v.ET = elapsed
        v.Q = elapsed >= pt
      } else {
        m.elapsed = 0
        v.ET = 0
        v.Q = false
      }
      return
    }

    case 'TOF': {
      const pt = num('PT')
      if (bool('IN')) {
        m.elapsed = 0
        v.ET = 0
        v.Q = true
        return
      }
      const elapsed = Math.min((m.elapsed ?? 0) + deltaMs, pt)
      m.elapsed = elapsed
      v.ET = elapsed
      v.Q = elapsed < pt
      return
    }

    case 'TP': {
      const pt = num('PT')
      const running = (m.running ?? 0) === 1
      if (!running) {
        if (bool('IN')) {
          m.running = 1
          m.elapsed = deltaMs
          v.ET = Math.min(deltaMs, pt)
          v.Q = pt > 0
        } else {
          v.ET = 0
          v.Q = false
        }
        return
      }
      const elapsed = Math.min((m.elapsed ?? 0) + deltaMs, pt)
      m.elapsed = elapsed
      v.ET = elapsed
      v.Q = elapsed < pt
      if (elapsed >= pt) m.running = 0
      return
    }

    case 'R_TRIG': {
      const clk = bool('CLK')
      v.Q = clk && (m.previous ?? 0) === 0
      m.previous = clk ? 1 : 0
      return
    }

    case 'F_TRIG': {
      const clk = bool('CLK')
      v.Q = !clk && (m.previous ?? 0) === 1
      m.previous = clk ? 1 : 0
      return
    }

    case 'CTU': {
      const cu = bool('CU')
      const rising = cu && (m.previous ?? 0) === 0
      m.previous = cu ? 1 : 0
      if (bool('R')) {
        v.CV = 0
        v.Q = false
        return
      }
      if (rising) v.CV = num('CV') + 1
      v.Q = num('CV') >= num('PV')
      return
    }

    case 'CTD': {
      const cd = bool('CD')
      const rising = cd && (m.previous ?? 0) === 0
      m.previous = cd ? 1 : 0
      if (bool('LD')) {
        v.CV = num('PV')
      } else if (rising) {
        v.CV = num('CV') - 1
      }
      v.Q = num('CV') <= 0
      return
    }

    case 'PID': {
      const pv = num('IN')
      const setpoint = num('SETP')
      // Direct acting compares the setpoint to the measurement; reverse acting
      // compares the measurement to the setpoint. Either way the gain is
      // positive, and the sign lives in one named place instead of in a comment
      // that the next engineer will not read.
      const error = bool('REV') ? pv - setpoint : setpoint - pv
      const kp = num('KP')
      const seconds = deltaMs / 1000

      const p = kp * error

      let integral = m.integral ?? 0
      if (num('TI') > 0 && seconds > 0) integral += (kp * seconds * error) / num('TI')
      const wanted = integral

      // The derivative acts on the measurement, not on the error: a setpoint
      // change must not reach the valve as a spike.
      const previous = m.previousPv
      const d =
        num('TD') > 0 && seconds > 0 && previous !== undefined
          ? (-kp * num('TD') * (pv - previous)) / seconds
          : 0
      m.previousPv = pv

      const low = Math.min(num('OUT_MIN'), num('OUT_MAX'))
      const high = Math.max(num('OUT_MIN'), num('OUT_MAX'))

      v.ERR = error
      v.TERM_P = p
      v.TERM_D = d

      if (bool('MAN')) {
        // Manual is still a valve position, so it is still bound by the valve's
        // travel. A preset cannot open a valve past its stop.
        const manual = Math.min(high, Math.max(low, num('MAN_OUT')))
        // Bumpless transfer: park the integral where the manual output already
        // is, so handing the valve back to the loop does not move it.
        integral = manual - p - d
        m.integral = integral
        v.TERM_I = integral
        v.OUT = manual
        v.SAT = manual !== num('MAN_OUT')
        return
      }

      // Anti-windup: an integral the output has no room for is an integral that
      // would have to be unwound before the loop responds again, which feels to
      // an operator like a valve that stopped listening. Hold it inside the range
      // the output can actually use.
      integral = Math.min(high - p - d, Math.max(low - p - d, integral))
      m.integral = integral
      const raw = p + integral + d
      const out = Math.min(high, Math.max(low, raw))
      v.TERM_I = integral
      v.OUT = out
      // At a stop means the controller asked for something the valve could not
      // do — either because the integral was held back or because the sum was
      // clamped. Comparing only the sum would hide the first case: the clamp
      // holds the sum exactly on the limit, so a wound-up loop would look free.
      v.SAT = raw !== out || integral !== wanted
      return
    }

    case 'SR': {
      v.Q1 = bool('S1') || (!bool('R') && bool('Q1'))
      return
    }

    case 'RS': {
      v.Q1 = !bool('R1') && (bool('S') || bool('Q1'))
      return
    }
  }
}
