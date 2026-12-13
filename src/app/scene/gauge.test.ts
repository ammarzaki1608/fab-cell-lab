import { describe, expect, it } from 'vitest'
import { buildGauge, dialAngle, GAUGE } from './gauge'
import { outsideEnvelope } from './parts'

/**
 * The pressure dial. It is the only place a Program's scaling mistake becomes
 * visible without reading a number, so it gets tests: the needle has to be able
 * to say "wide open", "on the pin" and "at the recipe", and it must never point
 * outside its own dial.
 */
const degrees = (radians: number): number => (radians * 180) / Math.PI

const needle = (pressureMbar: number): { x: number; y: number; rotation: readonly number[] } => {
  const part = buildGauge({ pressureMbar }).parts.find((candidate) => candidate.id === 'gauge-needle')!
  const rotation = part.rotation ?? [0, 0, 0]
  return { x: part.position[0], y: part.position[1], rotation }
}

describe('The chamber pressure dial', () => {
  it('sweeps 270 degrees over three decades', () => {
    expect(degrees(dialAngle(GAUGE.minMbar))).toBeCloseTo(-135, 6)
    expect(degrees(dialAngle(GAUGE.maxMbar))).toBeCloseTo(135, 6)
    // The middle of a log dial is the geometric mean, sqrt(0.01 × 10) = 0.316, so
    // one whole mbar sits a quarter of the way past upright.
    expect(degrees(dialAngle(1))).toBeCloseTo(45, 6)
  })

  it('puts the recipe pressure near the middle of the dial', () => {
    // log10(0.3 / 0.01) / 3 = 0.49 of the way round, so a little left of upright.
    expect(degrees(dialAngle(0.3))).toBeGreaterThan(-20)
    expect(degrees(dialAngle(0.3))).toBeLessThan(10)
  })

  it('rises monotonically, so a rising pressure moves one way', () => {
    const readings = [0.01, 0.03, 0.1, 0.3, 1, 3, 10]
    for (let index = 1; index < readings.length; index += 1) {
      expect(dialAngle(readings[index]!)).toBeGreaterThan(dialAngle(readings[index - 1]!))
    }
  })

  it('pins the needle instead of sailing off the dial', () => {
    for (const nonsense of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 16589]) {
      const angle = degrees(dialAngle(nonsense))
      expect(angle).toBeGreaterThanOrEqual(-135.000001)
      expect(angle).toBeLessThanOrEqual(135.000001)
    }
  })

  it('points the needle where the scale says, not just somewhere', () => {
    for (const pressure of [0.05, 0.3, 2.5]) {
      const part = needle(pressure)
      // The needle is a bar from the hub outwards, rotated about Z by -angle.
      const angle = Math.atan2(part.x - GAUGE.x, part.y - GAUGE.y)
      expect(angle).toBeCloseTo(dialAngle(pressure), 2)
      expect(part.rotation[2]).toBeCloseTo(-dialAngle(pressure), 6)
    }
  })

  it('shows an unscaled count as a pressure that is wrong, not as zero', () => {
    // A Program that forgot to scale hands the dial 16589 counts; the dial says
    // "above full scale", which is the mistake made visible.
    expect(degrees(dialAngle(16589))).toBeCloseTo(135, 6)
    expect(degrees(dialAngle(0))).toBeCloseTo(-135, 6)
    expect(Math.abs(degrees(dialAngle(16589)) - degrees(dialAngle(0)))).toBeGreaterThan(200)
  })

  it('is built inside the Cell, on the operator panel', () => {
    const { parts, labels } = buildGauge({ pressureMbar: 0.3 })
    expect(parts.length).toBeGreaterThan(8)
    expect(new Set(parts.map((part) => part.id)).size).toBe(parts.length)
    for (const part of parts) expect(outsideEnvelope(part)).toBe(false)
    expect(labels.map((label) => label.text)).toEqual(['PressureMbar'])
    // On the front face, to the right of the load port aperture, where an
    // operator standing at the tool can read it.
    for (const part of parts) {
      expect(part.position[2]).toBeGreaterThan(0.4)
      expect(part.position[0]).toBeGreaterThan(0.3)
      expect(part.position[0]).toBeLessThan(0.6)
    }
  })
})
