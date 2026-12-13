import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import { efemCell } from './cells/efem'

/**
 * The pumped chamber. This is the plant the Lab 7 loop has to regulate, so it
 * gets its own tests: a loop cannot be judged on a plant that does not obey the
 * equation in the doc, and a learner cannot be failed by a mechanism.
 *
 * The commands are outputs, so every test drives them the way a Program does —
 * by loading one. Forcing them would be faking the controller instead of the
 * world.
 */
const cell = efemCell

type Station = ReturnType<typeof createStation>

function start(program: string): Station {
  const station = createStation(cell)
  station.load(program)
  return station
}

const PUMP = (throttle: number, gas: boolean): string => `
PumpCmd := TRUE;
ThrottleCmd := ${throttle.toFixed(1)};
GasOn := ${gas ? 'TRUE' : 'FALSE'};
`

describe('The pumped chamber', () => {
  it('publishes the gauge as counts, not as a pressure', () => {
    const station = start(PUMP(100, false))
    station.step(1)
    // 6 mbar on a 0..10 mbar span, 4..20 mA, 5530..27648 counts: a live zero.
    expect(station.read('PressureRaw')).toBe(18801)
    expect(Math.abs(Number(station.read('ChamberPressure')) - 6)).toBeLessThan(0.001)
  })

  it('pumps down towards the base pressure while the gate is open', () => {
    const station = start(PUMP(100, false))
    station.advanceByMs(6000)
    const pressure = Number(station.read('ChamberPressure'))
    expect(pressure).toBeLessThan(6)
    expect(pressure).toBeGreaterThan(0.001)
  })

  it('settles where gas flow and pumping speed balance', () => {
    const station = start(PUMP(100, true))
    station.advanceByMs(30000)
    // p = p_base + Q / S with the gate wide open.
    const expected = 0.001 + (300 * 0.0127) / 40
    expect(Number(station.read('ChamberPressure'))).toBeCloseTo(expected, 1)
  })

  it('holds pressure with the throttle shut, and lets gas back in', () => {
    const station = start(PUMP(0, false))
    station.advanceByMs(4000)
    const held = Number(station.read('ChamberPressure'))
    expect(Math.abs(held - 6)).toBeLessThan(0.01)
    const gas = start(PUMP(0, true))
    gas.advanceByMs(4000)
    expect(Number(gas.read('ChamberPressure'))).toBeGreaterThan(held)
  })

  it('reports the pump ready only once it is up to speed', () => {
    const station = start(PUMP(100, false))
    expect(station.read('PumpReady')).toBe(false)
    station.advanceByMs(200)
    expect(station.read('PumpReady')).toBe(false)
    station.advanceByMs(800)
    expect(station.read('PumpReady')).toBe(true)
  })

  it('stops pumping when the pump faults, whatever the command says', () => {
    const station = start(PUMP(100, false))
    station.advanceByMs(2000)
    const before = Number(station.read('ChamberPressure'))
    station.setInput('PumpFault', true)
    station.load(PUMP(100, true)) // the old Program keeps the gas open; only the plant can stop it
    station.advanceByMs(10000)
    expect(station.read('PumpReady')).toBe(false)
    expect(Number(station.read('ChamberPressure'))).toBeGreaterThan(before)
  })

  it('carries the filtered gauge on the card, so the count is the gauge', () => {
    const station = start(PUMP(100, false))
    station.advanceByMs(400)
    const indicated = Number(station.read('ChamberPressure'))
    const fromCounts = ((Number(station.read('PressureRaw')) - 5530) * 10) / 22118
    expect(Math.abs(fromCounts - indicated)).toBeLessThan(1e-3)
  })

  it('never reports a negative pressure', () => {
    const station = start(PUMP(100, false))
    station.advanceByMs(60000)
    expect(Number(station.read('ChamberPressure'))).toBeGreaterThanOrEqual(0.001)
    expect(Number(station.read('PressureRaw'))).toBeGreaterThanOrEqual(0)
  })
})
