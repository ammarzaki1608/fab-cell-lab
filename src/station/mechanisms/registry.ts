import type { Mechanism, MechanismConfig } from './types'
import { createOhtHandoff } from './ohtHandoff'
import { createPneumaticDoor, defaultPneumaticDoor } from './pneumaticDoor'

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' ? value : fallback

export function createMechanism(config: MechanismConfig): Mechanism {
  switch (config.kind) {
    case 'pneumaticDoor':
      return createPneumaticDoor({ ...defaultPneumaticDoor, id: config.id, travelMs: numberOr(config.travelMs, 800) })
    case 'ohtHandoff':
      return createOhtHandoff({
        id: config.id,
        travelMs: numberOr(config.travelMs, 2500),
        hoistMs: numberOr(config.hoistMs, 900),
        handoffTimeoutMs: numberOr(config.handoffTimeoutMs, 4000),
        completeHoldMs: numberOr(config.completeHoldMs, 40),
      })
    default:
      throw new Error(`Unknown Mechanism kind '${config.kind}'`)
  }
}
