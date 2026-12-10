import type { CellConfig } from '../types'

/**
 * What is physically inside the carrier. A Program cannot read this — that is the
 * whole point of the mapping sensor — but a Lab's Test Cases and the 3D Cell can,
 * so a Case can present a full FOUP, an empty one, or one with a wafer lying
 * across two slots.
 */
export interface FoupContent {
  /** 1-based slot numbers that hold a wafer. */
  readonly slots: readonly number[]
  /** The slot a cross-slotted wafer starts in, if there is one. */
  readonly skewed?: number | null
}

/** A full carrier: what a fab sees most of the time. */
export const FULL_FOUP: FoupContent = { slots: Array.from({ length: 25 }, (_, index) => index + 1), skewed: null }

interface MapperConfigLike {
  readonly kind: string
  readonly slots?: readonly number[]
  readonly skewedCarrierSlot?: number | null
  readonly portWafers?: number
}

const mapperOf = (cell: CellConfig): MapperConfigLike | undefined =>
  cell.mechanisms.find((mechanism) => (mechanism as MapperConfigLike).kind === 'foupMapper') as
    | MapperConfigLike
    | undefined

/** The contents the Cell will actually present, for the renderer and for tests. */
export function foupOf(cell: CellConfig): FoupContent {
  const mapper = mapperOf(cell)
  if (!mapper) return FULL_FOUP
  return { slots: mapper.slots ?? [], skewed: mapper.skewedCarrierSlot ?? null }
}

/**
 * The same Cell with a different carrier inside it. Every Case gets its own FOUP
 * this way: the machine is unchanged, only what the door finds behind it is.
 */
export function withFoup(cell: CellConfig, content: FoupContent | null): CellConfig {
  if (content === null) return cell
  return {
    ...cell,
    mechanisms: cell.mechanisms.map((mechanism) => {
      const config = mechanism as MapperConfigLike
      if (config.kind === 'foupMapper') {
        return { ...config, slots: content.slots, skewedCarrierSlot: content.skewed ?? null }
      }
      // The robot that picks from the carrier has to agree with the mapper about
      // what is in it, or a Case with an empty FOUP would hand it a wafer anyway.
      if (config.kind === 'waferTransfer') return { ...config, portWafers: content.slots.length }
      return mechanism
    }),
  }
}
