import { FB_SPECS } from '../lang/fb'
import type { FbType } from '../types'
import type { BoxParam } from './types'

/**
 * How a block plugs into a rung.
 *
 * A box in a rung has one input fed by the power flow on its left and one
 * output that carries power out of its right. For every block that can sit in a
 * rung those are named members; for the PID they do not exist, because an analog
 * loop is a number, not a current.
 */
export interface FbFlow {
  /** The parameter the rung's power flow is wired to. */
  readonly flowIn: string
  /** The member whose TRUE carries power onward. */
  readonly flowOut: string
}

/** The blocks that can sit in a rung, in the order an editor offers them. */
export const FLOW_FBS: readonly FbType[] = [
  'TON',
  'TOF',
  'TP',
  'R_TRIG',
  'F_TRIG',
  'CTU',
  'CTD',
  'RS',
  'SR',
]

export const FB_FLOW: Readonly<Partial<Record<FbType, FbFlow>>> = {
  TON: { flowIn: 'IN', flowOut: 'Q' },
  TOF: { flowIn: 'IN', flowOut: 'Q' },
  TP: { flowIn: 'IN', flowOut: 'Q' },
  R_TRIG: { flowIn: 'CLK', flowOut: 'Q' },
  F_TRIG: { flowIn: 'CLK', flowOut: 'Q' },
  CTU: { flowIn: 'CU', flowOut: 'Q' },
  CTD: { flowIn: 'CD', flowOut: 'Q' },
  RS: { flowIn: 'S', flowOut: 'Q1' },
  SR: { flowIn: 'S1', flowOut: 'Q1' },
}

export const flowOf = (fb: FbType): FbFlow | undefined => FB_FLOW[fb]

/**
 * The parameters a block needs beyond the one the rung feeds, with a value that
 * does something. A timer with no preset never times out, which is a box that
 * quietly does nothing — so a new box starts with a preset rather than a blank.
 */
export function defaultParams(fb: FbType): readonly BoxParam[] {
  const spec = FB_SPECS[fb]
  const flow = flowOf(fb)
  const params: BoxParam[] = []
  for (const [name, type] of Object.entries(spec.params)) {
    if (name === flow?.flowIn) continue
    if (name === 'PT') params.push({ name, value: 'T#1s' })
    else if (name === 'PV') params.push({ name, value: '10' })
    else params.push({ name, value: type === 'BOOL' ? 'FALSE' : '0' })
  }
  return params
}
