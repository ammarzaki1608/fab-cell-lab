import type { Mechanism, MechanismConfig } from './types'
import { createOhtHandoff } from './ohtHandoff'
import { createTwoPosition } from './twoPosition'

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' ? value : fallback

const tagOr = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback

export function createMechanism(config: MechanismConfig): Mechanism {
  switch (config.kind) {
    case 'twoPosition':
      return createTwoPosition({
        id: config.id,
        travelMs: numberOr(config.travelMs, 800),
        commandTag: tagOr(config.commandTag, 'DoorOpenCmd'),
        positionTag: tagOr(config.positionTag, 'DoorPosition'),
        extendedSensorTag: tagOr(config.extendedSensorTag, 'DoorOpenSensor'),
        retractedSensorTag: tagOr(config.retractedSensorTag, 'DoorClosedSensor'),
      })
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
