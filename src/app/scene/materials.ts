/**
 * One PBR library for the whole Cell. Materials are data so the palette is
 * reviewed in one place and nothing in the scene invents a shade: an object is
 * brushed aluminium or it is not, and you can grep for which one it is.
 */
export interface MaterialDef {
  readonly color: string
  readonly metalness: number
  readonly roughness: number
  readonly transparent?: boolean
  readonly opacity?: number
  /** Emissive parts carry a little glow under the environment light. */
  readonly emissive?: string
  readonly emissiveIntensity?: number
}

export const MATERIALS = {
  /** Anodised aluminium extrusion: the frame of every tool in a fab. */
  frameProfile: { color: '#c6cad0', metalness: 0.92, roughness: 0.26 },
  /** Painted sheet-metal panel. */
  panelPainted: { color: '#e7e9ed', metalness: 0.12, roughness: 0.46 },
  /** Brushed stainless: load port face, shelf. */
  stainless: { color: '#b4bac2', metalness: 0.88, roughness: 0.24 },
  /** Polycarbonate window: you can see the EFEM through it. */
  polycarbonate: { color: '#93a9bb', metalness: 0.02, roughness: 0.06, transparent: true, opacity: 0.2 },
  /** Grey cable trunking along the top rail. */
  trunking: { color: '#5b626c', metalness: 0.35, roughness: 0.62 },
  /** Black rubber seals and bumpers. */
  rubber: { color: '#22262b', metalness: 0.0, roughness: 0.95 },
  /** The door plate, polished: it is the part that moves. */
  doorPlate: { color: '#c3cad3', metalness: 0.95, roughness: 0.18 },
  /** Epoxy floor. */
  floorEpoxy: { color: '#20252b', metalness: 0.05, roughness: 0.9 },
  /** Printed labels and decals. */
  decal: { color: '#f2f4f7', metalness: 0.0, roughness: 0.75 },
  /** Amber status beacon. */
  beacon: { color: '#f0a020', metalness: 0.1, roughness: 0.4, emissive: '#ff9d00', emissiveIntensity: 0.9 },
  /** Equipment base kick plate, darker than the panels. */
  basePlate: { color: '#3a4048', metalness: 0.5, roughness: 0.55 },
  /**
   * FOUP shell: moulded polycarbonate, and translucent in reality — you can see
   * the wafers through it. The Lab depends on that: a map the learner cannot see
   * is a map they cannot debug.
   */
  foupShell: { color: '#dfe3e6', metalness: 0.05, roughness: 0.18, transparent: true, opacity: 0.34 },
  /** FOUP base plate and the port door on its front. */
  foupBase: { color: '#8f959c', metalness: 0.2, roughness: 0.5 },
  /** An unmapped wafer: polished silicon, and in this light, almost a mirror. */
  wafer: { color: '#6b7784', metalness: 0.78, roughness: 0.14 },
  /** The same wafer once the map says it is there: cooler, and it reads as seen. */
  waferMapped: { color: '#a9c3da', metalness: 0.45, roughness: 0.1, emissive: '#1f3d55', emissiveIntensity: 0.7 },
} as const satisfies Record<string, MaterialDef>

export type MaterialId = keyof typeof MATERIALS

export const materialIds = Object.keys(MATERIALS) as MaterialId[]
