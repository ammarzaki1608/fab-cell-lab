import { FOUP } from './dimensions'
import type { BuildOptions, CellScene, Part, SceneLabel, Vec3 } from './parts'
import {
  ALIGNER,
  ALIGNER_AT,
  BLADE,
  BLADE_WIDTH,
  CHAMBER,
  CHAMBER_AT,
  CHAMBER_CENTRE_Z,
  LINK,
  PIVOT,
  WAFER_PLANE_Y,
} from './transferGeometry'

/**
 * The transfer robot, drawn from its two Servo axes.
 *
 * The Station publishes `RobotTheta` and `RobotRadius`, not the joint angles of a
 * two-link arm, so the renderer solves the elbow itself. That is the same split a
 * real EFEM makes: the controller knows a polar position, and the mechanism that
 * gets there is the arm's business.
 *
 * Nothing here is animated by the render loop. Every value comes from a Tag, so a
 * paused Station on Scan 400 draws exactly the arm the Program left behind.
 */
export interface ArmPose {
  readonly elbow: { readonly x: number; readonly z: number }
  readonly wrist: { readonly x: number; readonly z: number }
  /** Unit vector from the pivot towards the wrist, in the wafer plane. */
  readonly direction: { readonly x: number; readonly z: number }
}

/**
 * Two equal links, one elbow, and the convention that `theta` is measured from
 * +Z towards +X — the same convention the Mechanism reports.
 *
 * The elbow is chosen on one consistent side of the wrist chord. Picking the
 * nearer side would flip the arm halfway through a sweep, which is what a real
 * robot avoids by teaching its own elbow sense.
 */
export function armPose(theta: number, radius: number): ArmPose {
  const reach = Math.min(Math.max(radius, 0), LINK * 1.999)
  const direction = { x: Math.sin(theta), z: Math.cos(theta) }
  const wrist = { x: PIVOT.x + direction.x * reach, z: PIVOT.z + direction.z * reach }
  const mid = { x: PIVOT.x + (direction.x * reach) / 2, z: PIVOT.z + (direction.z * reach) / 2 }
  const half = reach / 2
  const height = Math.sqrt(Math.max(0, LINK * LINK - half * half))
  // The normal of the chord, turned the same way every time.
  const elbow = { x: mid.x - direction.z * height, z: mid.z + direction.x * height }
  return { elbow, wrist, direction }
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)

/** A link between two points in the wafer plane, as a box lying on its side. */
const link = (
  id: string,
  from: { readonly x: number; readonly z: number },
  to: { readonly x: number; readonly z: number },
  size: { readonly width: number; readonly thickness: number },
  y: number,
  material: Part['material'] = 'stainless',
): Part => {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const length = Math.hypot(dx, dz)
  // A box's local +X turns to (cos, 0, -sin) about Y, so this aims it at `to`.
  const turn = Math.atan2(-dz, dx)
  return {
    id,
    material,
    shape: { kind: 'box', size: [length, size.thickness, size.width] },
    position: [(from.x + to.x) / 2, y, (from.z + to.z) / 2],
    rotation: [0, turn, 0],
    shadow: 'cast',
  }
}

const discAt = (
  id: string,
  material: Part['material'],
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
): Part => ({
  id,
  material,
  shape: { kind: 'cylinder', radius, height, segments: 48 },
  position: [x, y, z],
  shadow: 'cast',
})

/**
 * Everything that moves during a transfer. Static furniture — the chamber body,
 * the column, the aligner pedestal — belongs to the Cell and is built once.
 */
export function buildTransfer(options: BuildOptions = {}): CellScene {
  const theta = options.robotTheta ?? Math.atan2(0.2 - PIVOT.x, 0.08 - PIVOT.z)
  const radius = options.robotRadius ?? Math.hypot(0.2 - PIVOT.x, 0.08 - PIVOT.z)
  const holding = options.holding ?? false
  const alignerWafer = options.alignerWafer ?? false
  const chamberWafer = options.chamberWafer ?? false
  const alignerAngle = options.alignerAngle ?? 0
  const slitOpen = clamp01(options.slitOpen ?? 0)

  const pose = armPose(theta, radius)
  const { wrist, direction } = pose
  // The blade reaches back from the wafer's centre: the wafer sits *on* it, so
  // its middle is where the wrist is.
  const forearmEnd = { x: wrist.x - direction.x * BLADE, z: wrist.z - direction.z * BLADE }
  const armY = WAFER_PLANE_Y
  const waferR = FOUP.waferDiameter / 2
  const waferH = FOUP.waferThickness

  const parts: Part[] = [
    link('robot-link-upper', PIVOT, pose.elbow, { width: 0.06, thickness: 0.035 }, armY),
    discAt('robot-elbow', 'stainless', 0.034, 0.05, pose.elbow.x, armY, pose.elbow.z),
    link('robot-link-fore', pose.elbow, forearmEnd, { width: 0.05, thickness: 0.028 }, armY),
    link(
      'robot-blade',
      forearmEnd,
      { x: wrist.x + direction.x * 0.01, z: wrist.z + direction.z * 0.01 },
      { width: BLADE_WIDTH, thickness: 0.008 },
      armY - 0.002,
      'basePlate',
    ),
    discAt('robot-wrist', 'basePlate', 0.026, 0.022, forearmEnd.x, armY + 0.004, forearmEnd.z),
  ]

  if (holding) {
    parts.push(discAt('robot-wafer', 'wafer', waferR, waferH, wrist.x, armY + 0.007, wrist.z))
  }

  // The aligner chuck. Two marks on opposite sides, because a rotationally
  // symmetric disc spinning looks exactly like a disc standing still.
  const chuckY = armY - ALIGNER.thickness / 2 - 0.002
  parts.push(discAt('aligner-chuck', 'basePlate', ALIGNER.radius, ALIGNER.thickness, ALIGNER_AT.x, chuckY, ALIGNER_AT.z))
  for (const side of [0, Math.PI]) {
    const angle = alignerAngle + side
    parts.push({
      id: `aligner-mark-${side === 0 ? 'a' : 'b'}`,
      material: 'stainless',
      shape: { kind: 'box', size: [ALIGNER.notchSize, 0.006, ALIGNER.notchSize] },
      position: [
        ALIGNER_AT.x + Math.cos(angle) * ALIGNER.radius * 0.62,
        chuckY + ALIGNER.thickness / 2 + 0.003,
        ALIGNER_AT.z + Math.sin(angle) * ALIGNER.radius * 0.62,
      ],
      shadow: 'none',
    })
  }
  if (alignerWafer) {
    parts.push(discAt('aligner-wafer', 'wafer', waferR, waferH, ALIGNER_AT.x, armY, ALIGNER_AT.z))
  }

  if (chamberWafer) {
    parts.push(discAt('chamber-wafer', 'wafer', waferR, waferH, CHAMBER_AT.x, armY, CHAMBER_AT.z))
  }

  // The gate: one plate over the slit, sliding down into the chamber body. A real
  // slit valve is a gate valve, so the plate is what you see move.
  const gateY = WAFER_PLANE_Y - slitOpen * CHAMBER.gateTravel
  parts.push({
    id: 'slit-gate',
    material: 'doorPlate',
    shape: { kind: 'box', size: [CHAMBER.slitWidth + 0.06, CHAMBER.slitHeight + 0.04, 0.012] },
    position: [CHAMBER_AT.x, gateY, CHAMBER.frontZ + 0.008],
    shadow: 'cast',
  })
  // Its guide rails do not move, so they are part of the static kit; the plate is
  // drawn a hair proud of them and slides between.

  const labels: SceneLabel[] = []
  return { parts, labels }
}

/** Where a wafer comes to rest, for the scene tests and for the camera. */
export const CHAMBER_MOUTH: Vec3 = [CHAMBER_AT.x, WAFER_PLANE_Y, CHAMBER_CENTRE_Z]
