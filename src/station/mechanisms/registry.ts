import type { Mechanism, MechanismConfig } from './types'
import { createPneumaticDoor, defaultPneumaticDoor } from './pneumaticDoor'

export function createMechanism(config: MechanismConfig): Mechanism {
  switch (config.kind) {
    case 'pneumaticDoor':
      return createPneumaticDoor({ ...defaultPneumaticDoor, id: config.id, travelMs: typeof config.travelMs === 'number' ? config.travelMs : 800 })
    default:
      throw new Error(`Unknown Mechanism kind '${config.kind}'`)
  }
}
