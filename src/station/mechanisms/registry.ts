import type { Mechanism, MechanismConfig } from './types'
import { createFoupMapper } from './foupMapper'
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
    case 'foupMapper':
      return createFoupMapper({
        id: config.id,
        slotCount: numberOr(config.slotCount, 25),
        slots: Array.isArray(config.slots) ? (config.slots as readonly number[]) : [],
        skewedCarrierSlot: typeof config.skewedCarrierSlot === 'number' ? config.skewedCarrierSlot : null,
        slotTag: tagOr(config.slotTag, 'MapSlot'),
        waferTag: tagOr(config.waferTag, 'MapWafer'),
        skewedTag: tagOr(config.skewedTag, 'MapSkewed'),
        sweepDoneTag: tagOr(config.sweepDoneTag, 'MapSweepDone'),
        doorPositionTag: tagOr(config.doorPositionTag, 'DoorPosition'),
        dockedTag: tagOr(config.dockedTag, 'DockInSensor'),
      })
    default:
      throw new Error(`Unknown Mechanism kind '${config.kind}'`)
  }
}
