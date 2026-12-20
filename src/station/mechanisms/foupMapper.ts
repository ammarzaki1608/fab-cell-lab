import type { Mechanism, MechanismIo } from './types'

/**
 * The mapping sensor: the one sensor on a load port whose job is to tell the PLC
 * what is inside a carrier it cannot otherwise see.
 *
 * It rides the port door. As the door opens, the sensor passes each of the FOUP's
 * slots in turn and reports what it finds there — nothing, a wafer, or a wafer
 * lying across two slots. The PLC's job is to remember those readings: this
 * sensor has no memory, and by the time the door is open it has already forgotten
 * slot 1.
 *
 * The alternative — telling the PLC what is in the carrier — is exactly the thing
 * a real fab cannot do: nothing in the tool knows the contents until it maps.
 */
export interface FoupMapperConfig {
  readonly id: string
  readonly slotCount: number
  /** 1-based slot numbers that hold a wafer. */
  readonly slots: readonly number[]
  /** The slot a cross-slotted wafer starts in; it also covers the next slot. */
  readonly skewedCarrierSlot?: number | null
  readonly slotTag: string
  readonly waferTag: string
  readonly skewedTag: string
  readonly sweepDoneTag: string
  readonly doorPositionTag: string
  readonly dockedTag: string
}

/** The door is effectively open; the sweep has reached the last slot. */
const SWEPT = 0.995

export function createFoupMapper(config: FoupMapperConfig): Mechanism {
  const has = new Set(config.slots)
  const skewed = config.skewedCarrierSlot ?? null

  return {
    tags: [config.slotTag, config.waferTag, config.skewedTag, config.sweepDoneTag],
    reset() {
      // The sensor holds no state: it reports its field every substep.
    },
    step(_dtMs: number, io: MechanismIo) {
      const docked = io.read(config.dockedTag) === true
      const door = Number(io.read(config.doorPositionTag) ?? 0)

      // No carrier sealed to the port, or a shut door: the sensor sees nothing
      // at all, and a PLC that reads a slot here must get 0, not slot 1.
      if (!docked || door <= 0) {
        io.write(config.slotTag, 0)
        io.write(config.waferTag, false)
        io.write(config.skewedTag, false)
        io.write(config.sweepDoneTag, false)
        return
      }

      const slot = Math.min(config.slotCount, Math.floor(door * config.slotCount) + 1)
      io.write(config.slotTag, slot)
      io.write(config.waferTag, has.has(slot))
      // A wafer bridging two slots reads as material in both. Only the first of
      // the pair is flagged, so a Program counting wafers knows to count this
      // reading and not the next one.
      io.write(config.skewedTag, skewed !== null && slot === skewed)
      io.write(config.sweepDoneTag, door >= SWEPT)
    },
  }
}
