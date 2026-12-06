import type { FbType, ScalarType, TagValue } from '../types'

export interface FbSpec {
  /** Parameters the caller can set, by IEC name. */
  readonly params: Readonly<Record<string, ScalarType>>
  /** Everything readable on the instance, parameters included. */
  readonly members: Readonly<Record<string, ScalarType>>
}

const timerSpec: FbSpec = {
  params: { IN: 'BOOL', PT: 'TIME' },
  members: { IN: 'BOOL', PT: 'TIME', Q: 'BOOL', ET: 'TIME' },
}

const edgeSpec: FbSpec = {
  params: { CLK: 'BOOL' },
  members: { CLK: 'BOOL', Q: 'BOOL' },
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
  for (const [name, type] of Object.entries(FB_SPECS[fbType].members)) {
    values[name] = type === 'BOOL' ? false : 0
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
