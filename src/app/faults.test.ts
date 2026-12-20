import { describe, expect, it } from 'vitest'
import { createStation, efemCell } from '../station'
import { isFaultActive, PLANT_FAULTS, type PlantFaultChoice } from './faults'

const choice = (id: string): PlantFaultChoice => PLANT_FAULTS.find((item) => item.id === id)!
const mbar = (raw: number): number => ((raw - 5530) * 10) / 22118

const run = (source: string, forMs: number, fault?: PlantFaultChoice) => {
  const station = createStation(efemCell)
  expect(station.load(source).ok).toBe(true)
  if (fault) station.inject(fault.fault)
  station.advanceByMs(forMs)
  return station
}

describe('the plant-fault table', () => {
  it('names a different Tag for every fault, since a Tag holds one at most', () => {
    const tags = PLANT_FAULTS.map((item) => item.fault.tag)
    expect(new Set(tags).size).toBe(tags.length)
    expect(PLANT_FAULTS.length).toBeGreaterThanOrEqual(4)
  })

  it('every fault is one the Cell accepts, and repairing it puts the Tag back', () => {
    for (const item of PLANT_FAULTS) {
      const station = createStation(efemCell)
      station.inject(item.fault)
      expect(station.injections()).toEqual([item.fault])
      expect(isFaultActive(station.injections(), item.fault)).toBe(true)
      station.repair(item.fault.tag)
      expect(station.injections()).toEqual([])
    }
  })

  it('a stuck dock switch leaves the plate in while the switch reads out', () => {
    const clean = run('DockCmd := TRUE;', 3000)
    expect(clean.read('DockInSensor')).toBe(true)
    expect(clean.read('DockOutSensor')).toBe(false)

    const stuck = run('DockCmd := TRUE;', 3000, choice('dock-switch-stuck'))
    expect(stuck.read('DockOutSensor')).toBe(false)
    expect(stuck.read('DockInSensor')).toBe(false)
  })

  it('a stuck clamp switch hides a clamp that closed', () => {
    const clean = run('ClampCmd := TRUE;', 2000)
    expect(clean.read('ClampClosedSensor')).toBe(true)
    const stuck = run('ClampCmd := TRUE;', 2000, choice('clamp-switch-stuck'))
    expect(stuck.read('ClampOpenSensor')).toBe(false)
    expect(stuck.read('ClampClosedSensor')).toBe(false)
  })

  it('a vacuum switch stuck on says a wafer is held with nothing commanded', () => {
    const clean = run('VacuumCmd := FALSE;', 1000)
    expect(clean.read('VacuumOk')).toBe(false)
    const stuck = run('VacuumCmd := FALSE;', 1000, choice('vacuum-switch-stuck-on'))
    expect(stuck.read('VacuumOk')).toBe(true)
  })

  it('a slow slit valve is the same gate, still opening, just not yet', () => {
    const clean = run('SlitValveCmd := TRUE;', 1000)
    expect(clean.read('SlitValveOpenSensor')).toBe(true)
    const slow = run('SlitValveCmd := TRUE;', 1000, choice('slit-valve-slow'))
    expect(slow.read('SlitValveOpenSensor')).toBe(false)
    // It does get there: a slow valve is late, not broken.
    slow.advanceByMs(4000)
    expect(slow.read('SlitValveOpenSensor')).toBe(true)
  })

  it('a slow door is late the same way', () => {
    const clean = run('DoorOpenCmd := TRUE;', 1200)
    expect(clean.read('DoorOpenSensor')).toBe(true)
    const slow = run('DoorOpenCmd := TRUE;', 1200, choice('door-slow'))
    expect(slow.read('DoorOpenSensor')).toBe(false)
  })

  it('a leak lifts the chamber pressure the pump had brought down', () => {
    const program = 'PumpCmd := TRUE;\nThrottleCmd := 100.0;'
    const clean = run(program, 30_000)
    const leaky = run(program, 30_000, choice('chamber-leak'))

    const cleanMbar = mbar(Number(clean.read('PressureRaw')))
    const leakyMbar = mbar(Number(leaky.read('PressureRaw')))
    expect(cleanMbar).toBeLessThan(0.15)
    expect(leakyMbar).toBeGreaterThan(cleanMbar + 0.1)
  })
})
