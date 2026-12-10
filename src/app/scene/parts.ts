import type { FoupContent } from '../../station'
import { CELL, CELL_ENVELOPE, FLOOR, FOUP, LOAD_PORT, OHT } from './dimensions'
import type { MaterialId } from './materials'
import { buildTransfer } from './transfer'
import {
  ALIGNER,
  ALIGNER_AT,
  CHAMBER,
  CHAMBER_AT,
  CHAMBER_BASE_Y,
  CHAMBER_CENTRE_Z,
  COLUMN_RADIUS,
  PORT_AT,
  PIVOT,
  WAFER_PLANE_Y,
} from './transferGeometry'

export type Vec3 = readonly [number, number, number]

export type Shape =
  | { readonly kind: 'box'; readonly size: Vec3 }
  | { readonly kind: 'cylinder'; readonly radius: number; readonly height: number; readonly segments?: number }
  | { readonly kind: 'plane'; readonly width: number; readonly height: number }

export type ShadowMode = 'cast' | 'receive' | 'both' | 'none'

export interface Part {
  readonly id: string
  readonly material: MaterialId
  readonly shape: Shape
  readonly position: Vec3
  readonly rotation?: Vec3
  readonly shadow: ShadowMode
  /** Text for a decal or label plate: the renderer draws it into a texture. */
  readonly text?: string
  /** Floor and grid: the room the Cell stands in, which is larger than the Cell. */
  readonly ground?: boolean
  /**
   * Fab infrastructure rather than part of the tool — the OHT rail reaches past
   * the Cell's own envelope because that is where the vehicle comes from.
   */
  readonly ambient?: boolean
}

/**
 * Parts that move with a Mechanism and are translated by the renderer every
 * frame, so a moving door never rebuilds the kit.
 *
 * Only the door is animated this way. The dock plate and the clamp pins are
 * placed by their Tag values on every render instead — they are slow mechanisms
 * whose position the Station already smooths, so smoothing them again in the
 * renderer would only add lag. Two ways to move, each for a reason.
 */
export const MOVING_PART_IDS = ['door', 'door-seal'] as const

export function splitMoving(parts: readonly Part[]): { moving: Part[]; fixed: Part[] } {
  const moving: Part[] = []
  const fixed: Part[] = []
  for (const part of parts) {
    if ((MOVING_PART_IDS as readonly string[]).includes(part.id)) moving.push(part)
    else fixed.push(part)
  }
  return { moving, fixed }
}

/** A Tag label floating beside the Mechanism it belongs to. */
export interface SceneLabel {
  readonly id: string
  readonly text: string
  readonly anchor: Vec3
  /** Belongs to fab infrastructure, so it may sit outside the Cell's envelope. */
  readonly ambient?: boolean
}

export interface CellScene {
  readonly parts: readonly Part[]
  readonly labels: readonly SceneLabel[]
}

export interface BuildOptions {
  /** 0 = shut, 1 = fully open. Comes straight from DoorPosition. */
  readonly doorOpen?: number
  /** 0 = parked at the far end of the rail, 1 = stopped over the port. */
  readonly vehiclePosition?: number
  /** 0 = hoist up, 1 = hoist down at the port shelf. */
  readonly hoistPosition?: number
  /** 0 = plate out, 1 = carrier docked against the port door. */
  readonly dockPosition?: number
  /** 0 = clamp pins clear, 1 = closed on the carrier base flange. */
  readonly clampPosition?: number
  /** The port's carrier sensor: a FOUP is standing on the shelf. */
  readonly carrierOnPort?: boolean
  /** A FOUP is hanging on the vehicle's hoist. */
  readonly carrierOnVehicle?: boolean
  /**
   * What is physically inside the carrier. The renderer draws it and a Program
   * cannot read it — that asymmetry is Lab 4.
   */
  readonly foup?: FoupContent | null
  /** The map the Program has written, in Tag order: index 0 is slot 1. */
  readonly slotMap?: readonly boolean[]
  /** The Program says the sweep finished, so the map is worth showing. */
  readonly mapDone?: boolean
  /** RobotTheta: the arm's bearing, radians from +Z towards +X. */
  readonly robotTheta?: number
  /** RobotRadius: how far the wrist is from the pivot, in metres. */
  readonly robotRadius?: number
  /** VacuumOk: the blade is actually holding a wafer. */
  readonly holding?: boolean
  readonly alignerWafer?: boolean
  /** AlignerAngle, radians — what makes the chuck look like it spins. */
  readonly alignerAngle?: number
  readonly chamberWafer?: boolean
  /** SlitValvePosition: 0 shut, 1 fully open. */
  readonly slitOpen?: number
  /**
   * How many of the carrier's wafers are somewhere else — on the blade, the
   * chuck or the chamber pedestal. The carrier cannot show a wafer that has left
   * it, and the scene knows where they are without asking a Program.
   */
  readonly wafersAway?: number
}

/** Where the OHT is, in metres: the tag values mapped onto the rail. */
export function ohtPlacement(options: BuildOptions): {
  readonly vehicleX: number
  readonly foupY: number
  readonly hoistTravel: number
} {
  const vehicleP = clamp01(options.vehiclePosition ?? 0)
  const hoistP = clamp01(options.hoistPosition ?? 0)
  const vehicleX = OHT.parkX + vehicleP * -OHT.parkX
  const foupY = OHT.carryUpY - hoistP * (OHT.carryUpY - OHT.carryDownY)
  return { vehicleX, foupY, hoistTravel: hoistP }
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)

/** Cheap triangle count: a box is 12, a plane 2, a cylinder 4 per side. */
export function estimateTriangles(parts: readonly Part[]): number {
  let total = 0
  for (const part of parts) {
    switch (part.shape.kind) {
      case 'box':
        total += 12
        break
      case 'plane':
        total += 2
        break
      case 'cylinder':
        total += 4 * (part.shape.segments ?? 16)
        break
    }
  }
  return total
}

/**
 * A part must sit inside the room, not outside it. The floor is the room.
 *
 * The extent is the part's box after its Y rotation, not before: a window 0.68 m
 * wide and turned to face ±X is 0.68 m of *Z*, and calling it 0.68 m of X would
 * fail a part that is where it belongs.
 */
export function outsideEnvelope(part: Part): boolean {
  if (part.ground || part.ambient) return false
  const [x, y, z] = part.position
  const half = (size: Vec3): Vec3 => [size[0] / 2, size[1] / 2, size[2] / 2]
  const own =
    part.shape.kind === 'box'
      ? half(part.shape.size)
      : part.shape.kind === 'cylinder'
        ? ([part.shape.radius, part.shape.height / 2, part.shape.radius] as Vec3)
        : ([part.shape.width / 2, part.shape.height / 2, 0] as Vec3)
  const turn = part.rotation?.[1] ?? 0
  const cos = Math.abs(Math.cos(turn))
  const sin = Math.abs(Math.sin(turn))
  const extent: Vec3 = [own[0] * cos + own[2] * sin, own[1], own[0] * sin + own[2] * cos]

  return (
    x - extent[0] < CELL_ENVELOPE.minX ||
    x + extent[0] > CELL_ENVELOPE.maxX ||
    y - extent[1] < CELL_ENVELOPE.minY ||
    y + extent[1] > CELL_ENVELOPE.maxY ||
    z - extent[2] < CELL_ENVELOPE.minZ ||
    z + extent[2] > CELL_ENVELOPE.maxZ
  )
}

/** A part that belongs to the fab rather than the tool, so it may leave the envelope. */
const ambientBox = (
  id: string,
  material: MaterialId,
  size: Vec3,
  position: Vec3,
): Part => ({ ...box(id, material, size, position), ambient: true })

const box = (
  id: string,
  material: MaterialId,
  size: Vec3,
  position: Vec3,
  shadow: ShadowMode = 'both',
): Part => ({ id, material, shape: { kind: 'box', size }, position, shadow })

const plane = (
  id: string,
  material: MaterialId,
  width: number,
  height: number,
  position: Vec3,
  rotation: Vec3,
  shadow: ShadowMode = 'receive',
  text?: string,
): Part => ({ id, material, shape: { kind: 'plane', width, height }, position, rotation, shadow, ...(text ? { text } : {}) })

const disc = (id: string, material: MaterialId, radius: number, height: number, position: Vec3): Part => ({
  id,
  material,
  shape: { kind: 'cylinder', radius, height, segments: 48 },
  position,
  shadow: 'cast',
})

/** Height of one slot above the carrier's own bottom face. */
const slotHeight = (slot: number): number => FOUP.firstSlotY + (slot - 1) * FOUP.slotPitch

/**
 * A carrier and the wafers inside it.
 *
 * The wafers are drawn whether or not the Program has mapped them — they are
 * physically there either way — and the map only decides how they *look*. That is
 * the point of the Lab in one line: the sensor does not create the wafers.
 */
function foupKit(
  shellId: string,
  baseId: string,
  at: { readonly x: number; readonly z: number; readonly baseY: number },
  options: BuildOptions,
  ambient = false,
): Part[] {
  const { foup = null, slotMap = [], mapDone = false } = options
  const wrap = (part: Part): Part => (ambient ? { ...part, ambient: true } : part)
  const parts: Part[] = [
    wrap(box(shellId, 'foupShell', [FOUP.width, FOUP.height, FOUP.depth], [at.x, at.baseY + FOUP.height / 2, at.z], 'cast')),
    wrap(box(baseId, 'foupBase', [FOUP.width - 0.02, 0.04, FOUP.depth - 0.02], [at.x, at.baseY + 0.02, at.z])),
  ]
  if (foup === null) return parts

  const away = Math.max(0, Math.round(options.wafersAway ?? 0))
  // Slots are drawn top-down out of the carrier: the highest ones leave first,
  // because the arm reaches in over the top of the stack.
  const present = away > 0 ? foup.slots.slice(0, Math.max(0, foup.slots.length - away)) : foup.slots

  for (const slot of present) {
    if (slot < 1 || slot > FOUP.slotCount) continue
    const mapped = mapDone && slotMap[slot - 1] === true
    const wafer = disc(`wafer-${slot}`, mapped ? 'waferMapped' : 'wafer', FOUP.waferDiameter / 2, FOUP.waferThickness, [
      at.x,
      at.baseY + slotHeight(slot),
      at.z,
    ])
    parts.push(wrap(slot === foup.skewed ? { ...wafer, rotation: [0.1, 0, 0] as Vec3 } : wafer))
  }
  return parts
}

/** How far the dock plate has carried the carrier in, in metres. */
export function dockOffset(options: BuildOptions): number {
  return clamp01(options.dockPosition ?? 0) * LOAD_PORT.dockTravel
}

/** How far each clamp pin has closed, in metres. */
export function clampOffset(options: BuildOptions): number {
  return clamp01(options.clampPosition ?? 0) * LOAD_PORT.clampTravel
}

export function buildCellStatic(options: BuildOptions = {}): CellScene {
  const doorOpen = clamp01(options.doorOpen ?? 0)
  const docked = dockOffset(options)
  const clamped = clampOffset(options)
  const { width, depth, height, profile } = CELL
  const halfWidth = width / 2 - profile / 2
  const halfDepth = depth / 2 - profile / 2
  const postBase = 0.06
  const postHeight = height - postBase - profile
  const postCentre = postBase + postHeight / 2

  // The operator faces +Z: the load port is on the front, the chamber behind.
  const frontFace = depth / 2 - 0.02
  const apertureCentreY = LOAD_PORT.shelfHeight + LOAD_PORT.apertureHeight / 2
  const doorY = apertureCentreY - doorOpen * LOAD_PORT.doorTravel
  const apertureBottom = LOAD_PORT.shelfHeight
  const apertureTop = apertureCentreY + LOAD_PORT.apertureHeight / 2

  const parts: Part[] = [
    // Floor and plinth.
    { ...plane('floor', 'floorEpoxy', 8, 8, [0, 0, 0], [-Math.PI / 2, 0, 0], 'receive'), ground: true },
    box('plinth', 'basePlate', [width - 0.04, 0.1, depth - 0.04], [0, 0.05, 0]),

    // Frame: four 60 mm posts and a top rail box.
    ...(
      [
        [-halfWidth, halfDepth],
        [halfWidth, halfDepth],
        [-halfWidth, -halfDepth],
        [halfWidth, -halfDepth],
      ] as const
    ).map(([x, z], index) =>
      box(`post-${index}`, 'frameProfile', [profile, postHeight, profile], [x, postCentre, z]),
    ),
    box('rail-front', 'frameProfile', [width, profile, profile], [0, height - profile / 2, halfDepth]),
    box('rail-back', 'frameProfile', [width, profile, profile], [0, height - profile / 2, -halfDepth]),
    box('rail-left', 'frameProfile', [profile, profile, depth], [-halfWidth, height - profile / 2, 0]),
    box('rail-right', 'frameProfile', [profile, profile, depth], [halfWidth, height - profile / 2, 0]),

    // Front face: sheet metal with a real hole in it. One slab would leave the
    // aperture covered, so opening the door would reveal a painted panel.
    box(
      'face-below-aperture',
      'panelPainted',
      [width - 2 * profile, apertureBottom - 0.12, 0.02],
      [0, (0.12 + apertureBottom) / 2, frontFace],
      'cast',
    ),
    box(
      'face-above-aperture',
      'panelPainted',
      [width - 2 * profile, 1.72 - apertureTop, 0.02],
      [0, (apertureTop + 1.72) / 2, frontFace],
      'cast',
    ),
    box(
      'face-left-of-aperture',
      'panelPainted',
      [(width - 2 * profile) / 2 - LOAD_PORT.apertureWidth / 2 - 0.05, LOAD_PORT.apertureHeight + 0.1, 0.02],
      [-(LOAD_PORT.apertureWidth / 2 + 0.05 + ((width - 2 * profile) / 2 - LOAD_PORT.apertureWidth / 2 - 0.05) / 2), apertureCentreY, frontFace],
      'cast',
    ),
    box(
      'face-right-of-aperture',
      'panelPainted',
      [(width - 2 * profile) / 2 - LOAD_PORT.apertureWidth / 2 - 0.05, LOAD_PORT.apertureHeight + 0.1, 0.02],
      [LOAD_PORT.apertureWidth / 2 + 0.05 + ((width - 2 * profile) / 2 - LOAD_PORT.apertureWidth / 2 - 0.05) / 2, apertureCentreY, frontFace],
      'cast',
    ),
    // Dark recess behind the aperture: through the open door you see the port
    // interior, not the back of the tool.
    {
      ...box('port-interior', 'rubber', [LOAD_PORT.apertureWidth, LOAD_PORT.apertureHeight, 0.01], [0, apertureCentreY, frontFace - 0.16], 'receive'),
      material: 'rubber' as const,
    },
    box('face-kick', 'basePlate', [width - 2 * profile, 0.12, 0.03], [0, 0.16, frontFace + 0.01]),

    // Load port: stainless aperture surround, shelf, FOUP rails, door plate.
    box('port-surround-top', 'stainless', [0.44, 0.05, 0.03], [0, apertureCentreY + LOAD_PORT.apertureHeight / 2 + 0.025, frontFace + 0.02]),
    box('port-surround-bottom', 'stainless', [0.44, 0.05, 0.03], [0, apertureCentreY - LOAD_PORT.apertureHeight / 2 - 0.025, frontFace + 0.02]),
    box('port-surround-left', 'stainless', [0.05, LOAD_PORT.apertureHeight, 0.03], [-LOAD_PORT.apertureWidth / 2 - 0.025, apertureCentreY, frontFace + 0.02]),
    box('port-surround-right', 'stainless', [0.05, LOAD_PORT.apertureHeight, 0.03], [LOAD_PORT.apertureWidth / 2 + 0.025, apertureCentreY, frontFace + 0.02]),
    box('port-shelf', 'stainless', [LOAD_PORT.shelfWidth, 0.04, LOAD_PORT.shelfDepth], [0, LOAD_PORT.shelfHeight - 0.02, frontFace + 0.06 - docked], 'both'),
    box('port-rail-left', 'rubber', [0.03, 0.02, LOAD_PORT.shelfDepth * 0.8], [-LOAD_PORT.shelfWidth / 2 + 0.05, LOAD_PORT.shelfHeight + 0.01, frontFace + 0.06 - docked]),
    box('port-rail-right', 'rubber', [0.03, 0.02, LOAD_PORT.shelfDepth * 0.8], [LOAD_PORT.shelfWidth / 2 - 0.05, LOAD_PORT.shelfHeight + 0.01, frontFace + 0.06 - docked]),
    box('port-bracket', 'stainless', [0.5, 0.06, 0.36], [0, LOAD_PORT.shelfHeight - 0.08, frontFace + 0.05 - docked]),

    // The clamp pins: two square pins at the shelf's edges that close on the
    // FOUP's base flange. Open they sit clear of a carrier; closed they touch.
    box(
      'clamp-pin-left',
      'stainless',
      [LOAD_PORT.clampPinSize, LOAD_PORT.clampPinHeight, LOAD_PORT.clampPinSize * 2],
      [-(FOUP.width / 2 + LOAD_PORT.clampPinSize / 2 + LOAD_PORT.clampTravel) + clamped, LOAD_PORT.shelfHeight + 0.015, frontFace + 0.06 - docked],
      'cast',
    ),
    box(
      'clamp-pin-right',
      'stainless',
      [LOAD_PORT.clampPinSize, LOAD_PORT.clampPinHeight, LOAD_PORT.clampPinSize * 2],
      [FOUP.width / 2 + LOAD_PORT.clampPinSize / 2 + LOAD_PORT.clampTravel - clamped, LOAD_PORT.shelfHeight + 0.015, frontFace + 0.06 - docked],
      'cast',
    ),

    // The door: moves only in Y, by exactly doorTravel between shut and open.
    box('door', 'doorPlate', [LOAD_PORT.doorWidth, LOAD_PORT.doorHeight, LOAD_PORT.doorThickness], [0, doorY, frontFace + 0.035], 'cast'),
    box('door-seal', 'rubber', [LOAD_PORT.doorWidth - 0.03, 0.012, 0.012], [0, doorY + LOAD_PORT.doorHeight / 2 - 0.01, frontFace + 0.05]),

    // Rear bulkhead and side panels; the left side is a window into the EFEM.
    box('rear-panel', 'panelPainted', [width - 2 * profile, 1.7, 0.02], [0, 1.0, -frontFace], 'cast'),
    box('side-panel-left', 'panelPainted', [0.02, 1.5, depth - 2 * profile], [-halfWidth, 1.05, 0], 'cast'),
    box('side-panel-right', 'panelPainted', [0.02, 1.5, depth - 2 * profile], [halfWidth, 1.05, 0], 'cast'),
    // The EFEM view window: big enough to watch a wafer go from the carrier to
    // the chamber, because watching it is the whole point of Lab 6.
    plane('window', 'polycarbonate', 0.68, 0.5, [-halfWidth - 0.011, WAFER_PLANE_Y + 0.02, 0.03], [0, -Math.PI / 2, 0], 'none'),
    box('window-frame-left', 'trunking', [0.03, 0.56, 0.03], [-halfWidth - 0.005, WAFER_PLANE_Y + 0.02, 0.385]),
    box('window-frame-right', 'trunking', [0.03, 0.56, 0.03], [-halfWidth - 0.005, WAFER_PLANE_Y + 0.02, -0.325]),
    box('window-frame-top', 'trunking', [0.03, 0.03, 0.74], [-halfWidth - 0.005, WAFER_PLANE_Y + 0.30, 0.03]),
    box('window-frame-bottom', 'trunking', [0.03, 0.03, 0.74], [-halfWidth - 0.005, WAFER_PLANE_Y - 0.26, 0.03]),

    // --- The EFEM interior: a deck, the robot's column, the aligner pedestal
    // and the process chamber behind the slit valve -------------------------
    box('efem-deck', 'basePlate', [width - 0.14, 0.03, depth - 0.14], [0, 0.115, 0], 'receive'),
    { ...disc('robot-column', 'stainless', COLUMN_RADIUS, WAFER_PLANE_Y - 0.13, [PIVOT.x, 0.13 + (WAFER_PLANE_Y - 0.13) / 2, PIVOT.z]) },
    {
      ...disc('robot-base', 'basePlate', COLUMN_RADIUS * 1.9, 0.03, [PIVOT.x, 0.145, PIVOT.z]),
    },
    disc(
      'aligner-pedestal',
      'stainless',
      ALIGNER.radius * 0.42,
      WAFER_PLANE_Y - 0.13 - ALIGNER.thickness,
      [ALIGNER_AT.x, 0.13 + (WAFER_PLANE_Y - 0.13 - ALIGNER.thickness) / 2, ALIGNER_AT.z],
    ),

    // The chamber: a box with a slit in the face that looks at the robot. Built
    // from strips rather than one slab, or the slit would be a painted line.
    box('chamber-base', 'basePlate', [CHAMBER.width, CHAMBER.wall, CHAMBER.depth], [CHAMBER_AT.x, CHAMBER_BASE_Y + CHAMBER.wall / 2, CHAMBER_CENTRE_Z]),
    box(
      'chamber-roof',
      'panelPainted',
      [CHAMBER.width, CHAMBER.wall, CHAMBER.depth],
      [CHAMBER_AT.x, CHAMBER_BASE_Y + CHAMBER.height - CHAMBER.wall / 2, CHAMBER_CENTRE_Z],
    ),
    box(
      'chamber-left',
      'panelPainted',
      [CHAMBER.wall, CHAMBER.height - 2 * CHAMBER.wall, CHAMBER.depth],
      [CHAMBER_AT.x - CHAMBER.width / 2 + CHAMBER.wall / 2, CHAMBER_BASE_Y + CHAMBER.height / 2, CHAMBER_CENTRE_Z],
    ),
    box(
      'chamber-right',
      'panelPainted',
      [CHAMBER.wall, CHAMBER.height - 2 * CHAMBER.wall, CHAMBER.depth],
      [CHAMBER_AT.x + CHAMBER.width / 2 - CHAMBER.wall / 2, CHAMBER_BASE_Y + CHAMBER.height / 2, CHAMBER_CENTRE_Z],
    ),
    box(
      'chamber-back',
      'panelPainted',
      [CHAMBER.width, CHAMBER.height - 2 * CHAMBER.wall, CHAMBER.wall],
      [CHAMBER_AT.x, CHAMBER_BASE_Y + CHAMBER.height / 2, CHAMBER_CENTRE_Z - CHAMBER.depth / 2 + CHAMBER.wall / 2],
    ),
    box(
      'chamber-face-under',
      'stainless',
      [CHAMBER.width, WAFER_PLANE_Y - CHAMBER.slitHeight / 2 - (CHAMBER_BASE_Y + CHAMBER.wall), CHAMBER.wall],
      [
        CHAMBER_AT.x,
        (CHAMBER_BASE_Y + CHAMBER.wall + WAFER_PLANE_Y - CHAMBER.slitHeight / 2) / 2,
        CHAMBER.frontZ - CHAMBER.wall / 2,
      ],
    ),
    box(
      'chamber-face-over',
      'stainless',
      [CHAMBER.width, CHAMBER_BASE_Y + CHAMBER.height - CHAMBER.wall - (WAFER_PLANE_Y + CHAMBER.slitHeight / 2), CHAMBER.wall],
      [
        CHAMBER_AT.x,
        (WAFER_PLANE_Y + CHAMBER.slitHeight / 2 + CHAMBER_BASE_Y + CHAMBER.height - CHAMBER.wall) / 2,
        CHAMBER.frontZ - CHAMBER.wall / 2,
      ],
    ),
    box(
      'chamber-face-left',
      'stainless',
      [(CHAMBER.width - CHAMBER.slitWidth) / 2, CHAMBER.slitHeight, CHAMBER.wall],
      [
        CHAMBER_AT.x - CHAMBER.slitWidth / 2 - (CHAMBER.width - CHAMBER.slitWidth) / 4,
        WAFER_PLANE_Y,
        CHAMBER.frontZ - CHAMBER.wall / 2,
      ],
    ),
    box(
      'chamber-face-right',
      'stainless',
      [(CHAMBER.width - CHAMBER.slitWidth) / 2, CHAMBER.slitHeight, CHAMBER.wall],
      [
        CHAMBER_AT.x + CHAMBER.slitWidth / 2 + (CHAMBER.width - CHAMBER.slitWidth) / 4,
        WAFER_PLANE_Y,
        CHAMBER.frontZ - CHAMBER.wall / 2,
      ],
    ),
    // The pedestal the wafer sits on inside. Drawn whether or not a wafer is on
    // it, because a chamber does not grow a pedestal when it is loaded.
    disc(
      'chamber-pedestal',
      'stainless',
      0.1,
      WAFER_PLANE_Y - CHAMBER_BASE_Y - CHAMBER.wall - FOUP.waferThickness / 2,
      [
        CHAMBER_AT.x,
        CHAMBER_BASE_Y + CHAMBER.wall + (WAFER_PLANE_Y - CHAMBER_BASE_Y - CHAMBER.wall - FOUP.waferThickness / 2) / 2,
        CHAMBER_AT.z,
      ],
    ),

    // Cable trunking along the top and down the back corner.
    box('trunking-top', 'trunking', [0.86, 0.07, 0.09], [0, height - 0.09, -0.28]),
    box('trunking-drop', 'trunking', [0.07, 0.72, 0.09], [0.32, height - 0.47, -0.28]),
    box('trunking-front', 'trunking', [0.7, 0.05, 0.06], [0, height - 0.11, 0.3]),

    // Amber beacon: the only emissive part in the Cell.
    {
      id: 'beacon',
      material: 'beacon',
      shape: { kind: 'cylinder', radius: 0.04, height: 0.1, segments: 24 },
      position: [0.47, height - 0.02, 0.36],
      shadow: 'cast',
    },
    box('beacon-base', 'basePlate', [0.06, 0.02, 0.06], [0.47, height - 0.07, 0.36]),

      // Decals: printed, not modelled.
    plane('decal-port', 'decal', 0.24, 0.06, [0, 1.52, frontFace + 0.012], [0, 0, 0], 'none', 'LOAD PORT 1'),
    plane('decal-efem', 'decal', 0.2, 0.05, [halfWidth + 0.012, 1.42, 0.1], [0, Math.PI / 2, 0], 'none', 'EFEM'),
    plane('decal-warn', 'decal', 0.16, 0.05, [0, 0.36, frontFace + 0.012], [0, 0, 0], 'none', 'PINCH HAZARD'),
  ]

  const labels: SceneLabel[] = [
    { id: 'label-open', text: 'OpenBtn', anchor: [-0.34, 0.86, frontFace + 0.22] },
    { id: 'label-door', text: 'DoorOpenCmd', anchor: [0.0, apertureCentreY + 0.3, frontFace + 0.14] },
    { id: 'label-position', text: 'DoorPosition', anchor: [0.34, LOAD_PORT.shelfHeight + 0.12, frontFace + 0.2] },
    { id: 'label-robot', text: 'RobotStationCmd', anchor: [PORT_AT.x, WAFER_PLANE_Y + 0.16, PORT_AT.z - 0.04] },
    { id: 'label-transfer', text: 'VacuumOk', anchor: [PIVOT.x + 0.18, WAFER_PLANE_Y + 0.10, PIVOT.z] },
    { id: 'label-aligner', text: 'AlignerDone', anchor: [ALIGNER_AT.x, WAFER_PLANE_Y + 0.14, ALIGNER_AT.z] },
    { id: 'label-valve', text: 'SlitValveCmd', anchor: [CHAMBER_AT.x + 0.2, WAFER_PLANE_Y + 0.12, CHAMBER.frontZ] },
    { id: 'label-carrier', text: 'CarrierPresent', anchor: [0.32, LOAD_PORT.shelfHeight + 0.42, frontFace + 0.24] },
    { id: 'label-handoff', text: 'COMPT', anchor: [-0.5, LOAD_PORT.shelfHeight + 0.5, frontFace + 0.26] },
  ]

  return { parts, labels }
}

/**
 * The overhead vehicle, its rail, and whatever carrier is in the air.
 *
 * Separated from the static kit because this part of the scene is telemetry:
 * its positions come straight from the Tag table, so it is rebuilt when a value
 * changes rather than when the page loads.
 */
export function buildOht(options: BuildOptions = {}): CellScene {
  const { carrierOnPort = false, carrierOnVehicle = false } = options
  const depth = CELL.depth
  const frontFace = depth / 2 - 0.02
  const portZ = frontFace + 0.06
  const railLength = OHT.railToX - OHT.railFromX
  const railCentreX = (OHT.railToX + OHT.railFromX) / 2
  const { vehicleX, foupY } = ohtPlacement(options)
  const vehicleY = OHT.railHeight - OHT.bodyHeight / 2 - 0.08
  const cableLength = vehicleY - OHT.bodyHeight / 2 - (foupY + FOUP.height) - 0.03

  const parts: Part[] = [
    // --- Overhead rail and vehicle -----------------------------------------
    // Fab infrastructure: it reaches past the Cell's envelope because that is
    // where the vehicle comes from.
    ambientBox('oht-rail-left', 'frameProfile', [railLength, OHT.beamWidth, OHT.beamWidth], [railCentreX, OHT.railHeight, portZ + OHT.railDepth / 2]),
    ambientBox('oht-rail-right', 'frameProfile', [railLength, OHT.beamWidth, OHT.beamWidth], [railCentreX, OHT.railHeight, portZ - OHT.railDepth / 2]),
    ambientBox('oht-hanger-near', 'frameProfile', [0.05, 0.22, 0.05], [OHT.railToX - 0.15, OHT.railHeight + 0.14, portZ]),
    ambientBox('oht-hanger-far', 'frameProfile', [0.05, 0.22, 0.05], [OHT.railFromX + 0.15, OHT.railHeight + 0.14, portZ]),

    // The vehicle itself: body under the rail, bogies on top of it.
    ambientBox('oht-body', 'panelPainted', [OHT.bodyWidth, OHT.bodyHeight, OHT.bodyDepth], [vehicleX, vehicleY, portZ]),
    ambientBox('oht-bogie', 'basePlate', [0.3, 0.05, OHT.railDepth * 0.8], [vehicleX, OHT.railHeight + 0.055, portZ]),
    ambientBox('oht-bumper', 'rubber', [OHT.bodyWidth, 0.03, 0.05], [vehicleX, vehicleY - OHT.bodyHeight / 2 - 0.015, portZ + OHT.bodyDepth / 2]),

    // The hoist: a cable that shortens as the FOUP rises, and its gripper.
    ...(cableLength > 0.005
      ? [
          ambientBox('oht-cable', 'trunking', [0.024, cableLength, 0.024], [vehicleX, vehicleY - OHT.bodyHeight / 2 - cableLength / 2, portZ]),
        ]
      : []),
    ambientBox('oht-gripper', 'stainless', [0.2, 0.03, 0.22], [vehicleX, foupY + FOUP.height + 0.015, portZ]),
  ]

  if (carrierOnVehicle) {
    // Hanging on the hoist: the same FOUP, at whatever height the hoist is at.
    // Cargo travels with the vehicle, so it may sit over the rail, not the Cell.
    parts.push(...foupKit('foup-on-vehicle', 'foup-base-vehicle', { x: vehicleX, z: portZ, baseY: foupY }, options, true))
  }
  if (carrierOnPort) {
    // Set down: standing on the shelf, which is a fixed height, not the hoist's
    // — and carried in with the dock plate, which is not fixed.
    const dockedZ = portZ - dockOffset(options)
    parts.push(...foupKit('foup-on-port', 'foup-base-port', { x: 0, z: dockedZ, baseY: OHT.carryDownY }, options))
  }

  const labels: SceneLabel[] = [
    // The vehicle parks outside the Cell, so its label does too.
    { id: 'label-oht', text: 'VehiclePosition', anchor: [vehicleX, OHT.railHeight + 0.34, portZ], ambient: true },
  ]

  return { parts, labels }
}

/** The whole scene: the tool, the fab around it, and whatever is moving. */
export function buildCell(options: BuildOptions = {}): CellScene {
  const base = buildCellStatic(options)
  const oht = buildOht(options)
  const transfer = buildTransfer(options)
  return {
    parts: [...base.parts, ...oht.parts, ...transfer.parts],
    labels: [...base.labels, ...oht.labels, ...transfer.labels],
  }
}

/** Tile lines on the floor, drawn as thin planes rather than a texture. */
export function floorGrid(): Part[] {
  const parts: Part[] = []
  const half = 4
  for (let index = -half; index <= half; index += 1) {
    const offset = index * FLOOR.tileSize
    parts.push(
      { ...plane(`grid-x-${index}`, 'basePlate', 8, 0.008, [0, 0.001, offset], [-Math.PI / 2, 0, 0], 'none'), ground: true },
      { ...plane(`grid-z-${index}`, 'basePlate', 0.008, 8, [offset, 0.001, 0], [-Math.PI / 2, 0, 0], 'none'), ground: true },
    )
  }
  return parts
}
