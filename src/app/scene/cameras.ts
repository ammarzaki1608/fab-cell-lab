import type { Vec3 } from './parts'

export interface CameraPreset {
  readonly id: 'operator' | 'maintenance' | 'overview'
  readonly label: string
  /** Eye height is the giveaway: a person stands at 1.6 m, a crane is above 2 m. */
  readonly position: Vec3
  readonly target: Vec3
  /** One line of why this view exists, shown in the HUD. */
  readonly purpose: string
}

/**
 * Three views with three jobs. The operator view is what the person at the tool
 * sees, so a door that opens into your face is obvious. The maintenance view is
 * from the EFEM side, where the robot is. The overview is for judging a whole
 * sequence without moving.
 */
export const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'operator',
    label: 'Operator',
    position: [1.25, 1.62, 2.05],
    target: [0, 1.05, 0.1],
    purpose: 'What the operator sees at the load port, at standing eye height',
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    position: [-2.35, 1.55, 1.0],
    target: [-0.3, 1.1, -0.05],
    purpose: 'The EFEM side: robot, aligner and the window into the transfer chamber',
  },
  {
    id: 'overview',
    label: 'Overview',
    position: [2.4, 2.9, 2.6],
    target: [0, 0.9, 0],
    purpose: 'The whole Cell, for judging a sequence end to end',
  },
]

/**
 * How far the eye stands off the Cell's own surfaces. A preset that sits a
 * forearm's length from a panel shows a flat grey wall, which is what the
 * first maintenance view did.
 */
export function standoff(preset: CameraPreset): number {
  const across = (value: number, half: number) => Math.max(0, Math.abs(value) - half)
  const [x, y, z] = preset.position
  // The Cell's outside faces: 1.26 wide, 2.0 tall, 0.96 deep, on the floor.
  const dx = across(x, 0.63)
  const dy = y < 0 ? -y : y > CELL_HEIGHT ? y - CELL_HEIGHT : 0
  const dz = across(z, 0.48)
  return Math.hypot(dx, dy, dz)
}

const CELL_HEIGHT = 2.0

export function findPreset(id: CameraPreset['id']): CameraPreset {
  const preset = CAMERA_PRESETS.find((candidate) => candidate.id === id)
  if (!preset) throw new Error(`Unknown camera preset '${id}'`)
  return preset
}

/** Distance from eye to target, the number OrbitControls constrains. */
export function orbitDistance(preset: CameraPreset): number {
  const [x, y, z] = preset.position
  const [tx, ty, tz] = preset.target
  return Math.hypot(x - tx, y - ty, z - tz)
}
