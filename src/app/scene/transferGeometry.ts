import { OHT } from './dimensions'
import { FOUP } from './dimensions'
import { TRANSFER_PIVOT, TRANSFER_STATIONS } from '../../station'

/**
 * Where the transfer module's furniture stands, in the Cell's own metres.
 *
 * The stations come from the Station, because the arm's Servo axes were computed
 * from them: a chuck drawn anywhere else would be a chuck the arm reaches past.
 * Everything here is derived from those four points, so moving a station moves
 * its furniture with it.
 */
const stationAt = (name: string) => {
  const found = TRANSFER_STATIONS.find((station) => station.name === name)
  if (!found) throw new Error(`no transfer station '${name}'`)
  return found
}

export const PORT_AT = stationAt('LoadPort')
export const ALIGNER_AT = stationAt('Aligner')
export const CHAMBER_AT = stationAt('Chamber')
export const PIVOT = TRANSFER_PIVOT

/**
 * The wafer plane. A docked carrier has slot 1 at 952 mm and slot 25 at 1192 mm;
 * the arm reaches in at a taught mid-slot height, which is what a real EFEM does
 * rather than servicing every slot.
 */
export const WAFER_PLANE_Y = OHT.carryDownY + FOUP.firstSlotY + 0.08

/** Both links are the same length, which is what lets the elbow solve anywhere. */
export const LINK = 0.18
/** From the wrist to the wafer centre: the blade is the wafer's own radius. */
export const BLADE = 0.17
export const BLADE_WIDTH = 0.11
export const COLUMN_RADIUS = 0.035

export const CHAMBER = {
  /** The face the slit valve sits in, 70 mm in front of where the wafer rests. */
  frontZ: CHAMBER_AT.z + 0.07,
  depth: 0.3,
  width: 0.4,
  height: 0.34,
  wall: 0.02,
  /** A wafer passes through edge-on, so the slit is wide and thin. */
  slitWidth: 0.36,
  slitHeight: 0.06,
  /** How far the gate slides down to open. */
  gateTravel: 0.1,
} as const

/** The chamber's own centre: front face pushed back by half its depth. */
export const CHAMBER_CENTRE_Z = CHAMBER.frontZ - CHAMBER.depth / 2
export const CHAMBER_BASE_Y = WAFER_PLANE_Y - CHAMBER.height / 2 + 0.02

export const ALIGNER = {
  radius: 0.15,
  thickness: 0.03,
  /** A notch mark on the chuck: without it a spinning disc looks still. */
  notchSize: 0.03,
} as const
