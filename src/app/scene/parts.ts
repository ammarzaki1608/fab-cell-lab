import { CELL, CELL_ENVELOPE, FLOOR, LOAD_PORT } from './dimensions'
import type { MaterialId } from './materials'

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
}

/**
 * Parts that move with a Mechanism. They are built once at rest and translated
 * by the renderer every frame, so a moving door never rebuilds the kit.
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
}

export interface CellScene {
  readonly parts: readonly Part[]
  readonly labels: readonly SceneLabel[]
}

export interface BuildOptions {
  /** 0 = shut, 1 = fully open. Comes straight from DoorPosition. */
  readonly doorOpen?: number
}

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

/** A part must sit inside the room, not outside it. The floor is the room. */
export function outsideEnvelope(part: Part): boolean {
  if (part.ground) return false
  const [x, y, z] = part.position
  const half = (size: Vec3): Vec3 => [size[0] / 2, size[1] / 2, size[2] / 2]
  const extent =
    part.shape.kind === 'box'
      ? half(part.shape.size)
      : part.shape.kind === 'cylinder'
        ? ([part.shape.radius, part.shape.height / 2, part.shape.radius] as Vec3)
        : ([part.shape.width / 2, part.shape.height / 2, 0] as Vec3)

  return (
    x - extent[0] < CELL_ENVELOPE.minX ||
    x + extent[0] > CELL_ENVELOPE.maxX ||
    y - extent[1] < CELL_ENVELOPE.minY ||
    y + extent[1] > CELL_ENVELOPE.maxY ||
    z - extent[2] < CELL_ENVELOPE.minZ ||
    z + extent[2] > CELL_ENVELOPE.maxZ
  )
}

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

/**
 * The Cell's geometry, as data. The renderer walks this list; nothing is
 * positioned in JSX. That is what lets the dimensions be tested without a GPU —
 * and there is no GPU in the environment this was built in.
 */
export function buildCell({ doorOpen = 0 }: BuildOptions = {}): CellScene {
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
    box('port-shelf', 'stainless', [LOAD_PORT.shelfWidth, 0.04, LOAD_PORT.shelfDepth], [0, LOAD_PORT.shelfHeight - 0.02, frontFace + 0.06], 'both'),
    box('port-rail-left', 'rubber', [0.03, 0.02, LOAD_PORT.shelfDepth * 0.8], [-LOAD_PORT.shelfWidth / 2 + 0.05, LOAD_PORT.shelfHeight + 0.01, frontFace + 0.06]),
    box('port-rail-right', 'rubber', [0.03, 0.02, LOAD_PORT.shelfDepth * 0.8], [LOAD_PORT.shelfWidth / 2 - 0.05, LOAD_PORT.shelfHeight + 0.01, frontFace + 0.06]),
    box('port-bracket', 'stainless', [0.5, 0.06, 0.36], [0, LOAD_PORT.shelfHeight - 0.08, frontFace + 0.05]),

    // The door: moves only in Y, by exactly doorTravel between shut and open.
    box('door', 'doorPlate', [LOAD_PORT.doorWidth, LOAD_PORT.doorHeight, LOAD_PORT.doorThickness], [0, doorY, frontFace + 0.035], 'cast'),
    box('door-seal', 'rubber', [LOAD_PORT.doorWidth - 0.03, 0.012, 0.012], [0, doorY + LOAD_PORT.doorHeight / 2 - 0.01, frontFace + 0.05]),

    // Rear bulkhead and side panels; the left side is a window into the EFEM.
    box('rear-panel', 'panelPainted', [width - 2 * profile, 1.7, 0.02], [0, 1.0, -frontFace], 'cast'),
    box('side-panel-left', 'panelPainted', [0.02, 1.5, depth - 2 * profile], [-halfWidth, 1.05, 0], 'cast'),
    box('side-panel-right', 'panelPainted', [0.02, 1.5, depth - 2 * profile], [halfWidth, 1.05, 0], 'cast'),
    plane('window', 'polycarbonate', 0.42, 0.46, [-halfWidth - 0.011, 1.25, -0.05], [0, -Math.PI / 2, 0], 'none'),
    box('window-frame-left', 'trunking', [0.03, 0.5, 0.03], [-halfWidth - 0.005, 1.25, 0.19]),
    box('window-frame-right', 'trunking', [0.03, 0.5, 0.03], [-halfWidth - 0.005, 1.25, -0.29]),

    // Cable trunking along the top and down the back corner.
    box('trunking-top', 'trunking', [0.86, 0.07, 0.09], [0, height - 0.09, -0.28]),
    box('trunking-drop', 'trunking', [0.07, 0.72, 0.09], [0.32, height - 0.47, -0.28]),
    box('trunking-front', 'trunking', [0.7, 0.05, 0.06], [0, height - 0.11, 0.3]),

    // Amber beacon: the only emissive part in the Cell.
    {
      id: 'beacon',
      material: 'beacon',
      shape: { kind: 'cylinder', radius: 0.035, height: 0.09, segments: 16 },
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
    { id: 'label-robot', text: 'RobotHome', anchor: [-halfWidth - 0.08, 1.55, -0.05] },
    { id: 'label-transfer', text: 'TransferActive', anchor: [-halfWidth - 0.08, 1.25, -0.05] },
  ]

  return { parts, labels }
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
