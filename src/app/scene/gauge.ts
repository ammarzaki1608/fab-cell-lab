import { CELL } from './dimensions'
import type { CellScene, Part, SceneLabel } from './parts'

/**
 * The chamber's pressure gauge on the operator panel.
 *
 * A dial, not a number, and for a reason: a real vacuum gauge is read at a glance
 * from across the aisle, and a needle that moves is what tells you the loop is
 * alive. The scale is logarithmic over three decades (0.01 to 10 mbar) because a
 * linear dial spends nine tenths of its travel on pressures no recipe uses —
 * 0.3 mbar would sit on the pin.
 *
 * The needle is driven by **PressureMbar**, the value the Program produced from
 * the raw count, not by the chamber itself. That is deliberate: a gauge that
 * always told the truth would never teach anyone to scale one. Leave the scaling
 * out and the needle stays on the pin while the chamber is at 6 mbar.
 */
export const GAUGE = {
  minMbar: 0.01,
  maxMbar: 10,
  /** Total needle sweep: 270°, the way every panel meter is made. */
  sweep: (270 * Math.PI) / 180,
  x: 0.395,
  y: 1.07,
  /** Front face of the tool: depth/2 less the panel's own thickness. */
  z: CELL.depth / 2 - 0.02,
  radius: 0.055,
} as const

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/**
 * Where the needle points, in radians from straight up, positive clockwise.
 *
 * A pressure of 0 or a nonsense value (counts that were never scaled) pins the
 * needle at the low end rather than sailing off the dial: the meter can only say
 * what it can say.
 */
export function dialAngle(pressureMbar: number): number {
  const finite = Number.isFinite(pressureMbar) ? pressureMbar : GAUGE.minMbar
  const pressure = clamp(finite, GAUGE.minMbar, GAUGE.maxMbar)
  const decades = Math.log10(pressure / GAUGE.minMbar) / Math.log10(GAUGE.maxMbar / GAUGE.minMbar)
  return (decades - 0.5) * GAUGE.sweep
}

const boxPart = (
  id: string,
  material: Part['material'],
  size: readonly [number, number, number],
  position: readonly [number, number, number],
  rotation?: readonly [number, number, number],
): Part => ({
  id,
  material,
  shape: { kind: 'box', size: [size[0], size[1], size[2]] },
  position: [position[0], position[1], position[2]],
  ...(rotation === undefined ? {} : { rotation: [rotation[0], rotation[1], rotation[2]] }),
  shadow: 'cast',
})

/** A small bar from the hub outwards, used for both ticks and the needle. */
const radial = (
  id: string,
  material: Part['material'],
  angle: number,
  inner: number,
  outer: number,
  width: number,
  z: number,
): Part => {
  const mid = (inner + outer) / 2
  const length = outer - inner
  return boxPart(
    id,
    material,
    [width, length, 0.0015],
    [GAUGE.x + Math.sin(angle) * mid, GAUGE.y + Math.cos(angle) * mid, GAUGE.z + z],
    // A box's long axis is Y, and a rotation about Z by -angle tips +Y towards
    // (sin angle, cos angle): the direction the needle should point.
    [0, 0, -angle],
  )
}

/** The dial and its needle. The needle is rebuilt when the pressure moves. */
export function buildGauge(options: { readonly pressureMbar?: number } = {}): CellScene {
  const angle = dialAngle(options.pressureMbar ?? 0)
  const { x, y, z, radius } = GAUGE

  const parts: Part[] = [
    // Housing and bezel, standing proud of the panel like a real meter.
    boxPart('gauge-body', 'panelPainted', [2 * radius + 0.02, 2 * radius + 0.02, 0.024], [x, y, z + 0.012]),
    {
      id: 'gauge-bezel',
      material: 'stainless',
      shape: { kind: 'cylinder', radius: radius + 0.006, height: 0.008, segments: 40 },
      position: [x, y, z + 0.022],
      // A cylinder stands on Y by default; the dial faces +Z, at the operator.
      rotation: [Math.PI / 2, 0, 0],
      shadow: 'cast',
    },
    {
      id: 'gauge-face',
      material: 'decal',
      shape: { kind: 'cylinder', radius, height: 0.006, segments: 40 },
      position: [x, y, z + 0.026],
      rotation: [Math.PI / 2, 0, 0],
      shadow: 'receive',
    },
    // Four decade marks: three decades of scale, four ticks.
    radial('gauge-tick-min', 'rubber', dialAngle(GAUGE.minMbar), radius - 0.012, radius - 0.002, 0.004, 0.030),
    radial('gauge-tick-low', 'rubber', dialAngle(0.1), radius - 0.012, radius - 0.002, 0.004, 0.030),
    radial('gauge-tick-mid', 'rubber', dialAngle(1), radius - 0.012, radius - 0.002, 0.004, 0.030),
    radial('gauge-tick-max', 'rubber', dialAngle(GAUGE.maxMbar), radius - 0.012, radius - 0.002, 0.004, 0.030),
    // The recipe point: 0.3 mbar is where the Lab's process sits, so the dial
    // says where that is even when the needle is somewhere else.
    radial('gauge-mark-recipe', 'beacon', dialAngle(0.3), radius - 0.010, radius - 0.001, 0.0025, 0.031),
    radial('gauge-needle', 'beacon', angle, 0, radius - 0.006, 0.0032, 0.034),
    boxPart('gauge-hub', 'rubber', [0.012, 0.012, 0.004], [x, y, z + 0.035], [0, 0, Math.PI / 4]),
    // What the dial is, in words, where a person reading it would look.
    {
      id: 'gauge-caption',
      material: 'decal',
      shape: { kind: 'plane', width: 0.13, height: 0.026 },
      position: [x, y - radius - 0.022, z + 0.013],
      rotation: [0, 0, 0],
      shadow: 'receive',
      text: 'CHAMBER mbar',
    },
  ]

  const labels: SceneLabel[] = [{ id: 'label-pressure', text: 'PressureMbar', anchor: [x, y + radius + 0.06, z + 0.12] }]

  return { parts, labels }
}
