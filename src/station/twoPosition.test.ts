import { describe, expect, it } from 'vitest'
import { createStation, efemCell } from './index'
import type { Station } from './index'
import { createTwoPosition } from './mechanisms/twoPosition'

/**
 * The clamp and the dock plate are the same machine again: a two-position
 * pneumatic actuator that reports where it is. These tests drive them through a
 * Station, on the Tags a Program would read, because that is the only seam that
 * matters (ADR-0001).
 */
const stationWith = (source: string): Station => {
  const station = createStation(efemCell)
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
  return station
}

const real = (station: Station, tag: string): number => Number(station.read(tag))
const bool = (station: Station, tag: string): boolean => station.read(tag) === true

/** Step until `done`, failing with the Sim Time reached if it never is. */
const until = (station: Station, what: string, done: () => boolean, limitMs = 10_000): number => {
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < limitMs) {
    station.step(1)
    if (done()) return station.simTimeMs() - started
  }
  throw new Error(`'${what}' never happened within ${limitMs} ms`)
}

describe('Two-position pneumatic actuator', () => {
  it('extends on command and seats, then retracts when the command drops', () => {
    // The command comes from an input, because an output belongs to the Program
    // and the field cannot force it — that rule is what keeps a Case honest.
    const station = stationWith('ClampCmd := LoadStart;\nDockCmd := FALSE;\n')
    station.force('LoadStart', true)
    expect(bool(station, 'ClampClosedSensor')).toBe(false)
    expect(bool(station, 'ClampOpenSensor')).toBe(true)

    const out = until(station, 'clamp seats', () => bool(station, 'ClampClosedSensor'))
    expect(out).toBeLessThan(1200)
    // The seat sensor trips just before the mechanical stop, exactly as a real
    // proximity switch does — and the stroke then finishes.
    expect(real(station, 'ClampPosition')).toBeGreaterThanOrEqual(0.98)
    station.step(20)
    expect(real(station, 'ClampPosition')).toBe(1)
    expect(bool(station, 'ClampOpenSensor')).toBe(false)
    // A clamp that seats in a Scan is not a clamp: real ones take time, and a
    // Program that assumes instant motion will be wrong on the real machine.
    expect(out).toBeGreaterThan(100)

    station.force('LoadStart', false)
    const back = until(station, 'clamp releases', () => bool(station, 'ClampOpenSensor'))
    expect(back).toBeLessThan(1200)
    // Retracted is the mirror of seated: the switch trips a little short of 0.
    expect(real(station, 'ClampPosition')).toBeLessThanOrEqual(0.02)
    station.step(20)
    expect(real(station, 'ClampPosition')).toBe(0)
  })

  it('never claims a seat it has not reached, and never leaves the end stops', () => {
    const station = stationWith('ClampCmd := TRUE;\nDockCmd := TRUE;\n')
    for (let scan = 0; scan < 400; scan += 1) {
      station.step(1)
      const clamp = real(station, 'ClampPosition')
      const dock = real(station, 'DockPosition')
      expect(clamp).toBeGreaterThanOrEqual(0)
      expect(clamp).toBeLessThanOrEqual(1)
      expect(dock).toBeGreaterThanOrEqual(0)
      expect(dock).toBeLessThanOrEqual(1)
      // The seat sensors are truthful: a closed sensor at half travel would let
      // a Program advance the sequence into a machine that is not there yet.
      expect(bool(station, 'ClampClosedSensor')).toBe(clamp >= 0.98)
      expect(bool(station, 'DockInSensor')).toBe(dock >= 0.98)
    }
  })

  it('keeps each actuator on its own stroke', () => {
    // Same code, different Tag names: a shared default would let the clamp write
    // the dock's position, which no test of one actuator alone would catch.
    const station = stationWith('ClampCmd := TRUE;\nDockCmd := FALSE;\n')
    until(station, 'clamp seats', () => bool(station, 'ClampClosedSensor'))
    expect(bool(station, 'DockInSensor')).toBe(false)
    expect(real(station, 'DockPosition')).toBe(0)

    const docked = stationWith('ClampCmd := FALSE;\nDockCmd := TRUE;\n')
    until(docked, 'dock seats', () => bool(docked, 'DockInSensor'))
    expect(bool(docked, 'ClampClosedSensor')).toBe(false)
  })

  it('the longer stroke takes longer, on the same profile', () => {
    // Dock is 1200 ms, clamp is 500 ms. If the profile ignored travelMs every
    // actuator would snap, and the sequence timing lessons would be fiction.
    const clamp = stationWith('ClampCmd := TRUE;\nDockCmd := FALSE;\n')
    const dock = stationWith('ClampCmd := FALSE;\nDockCmd := TRUE;\n')
    const clampMs = until(clamp, 'clamp seats', () => bool(clamp, 'ClampClosedSensor'))
    const dockMs = until(dock, 'dock seats', () => bool(dock, 'DockInSensor'))
    expect(dockMs).toBeGreaterThan(clampMs)
  })

  it('takes the seat sensor from position, not from the command', () => {
    // A mechanism that reports "seated" because it was told to is the bug this
    // whole exercise exists to teach against.
    const io = new Map<string, boolean | number>()
    const actuator = createTwoPosition({
      id: 'probe',
      travelMs: 400,
      commandTag: 'Cmd',
      positionTag: 'Pos',
      extendedSensorTag: 'In',
      retractedSensorTag: 'Out',
    })
    io.set('Cmd', true)
    // One 1 ms substep must not finish a 400 ms stroke.
    actuator.step(1, { read: (name) => io.get(name), write: (name, value) => io.set(name, value) })
    expect(io.get('In')).toBe(false)
    for (let ms = 0; ms < 400; ms += 1) {
      actuator.step(1, { read: (name) => io.get(name), write: (name, value) => io.set(name, value) })
    }
    expect(io.get('Pos')).toBe(1)
    expect(io.get('In')).toBe(true)
  })
})
