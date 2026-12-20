import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import { efemCell } from './cells/efem'

/**
 * Faults of the plant, injected from outside the Program. A Test Case uses them
 * to ask "what does your logic do when the machine lies to it?", and the answer
 * has to be the same every time: a fault is a fact about the machine on Sim
 * Time, not a coin toss.
 */
const cell = efemCell
type Station = ReturnType<typeof createStation>

function start(program: string): Station {
  const station = createStation(cell)
  station.load(program)
  return station
}

const DOCK = `
ClampCmd := TRUE;
DockCmd := TRUE;
DoorOpenCmd := FALSE;
`

describe('A stuck sensor', () => {
  it('reports its value while the machine keeps moving', () => {
    const station = start(DOCK)
    station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: false })
    station.advanceByMs(2000)
    // The dock plate really is home: the position Tag and the other seat say so.
    expect(station.read('DockPosition')).toBe(1)
    expect(station.read('DockOutSensor')).toBe(false)
    // ...and the switch that should agree is lying.
    expect(station.read('DockInSensor')).toBe(false)
  })

  it('says nothing about a sensor the Cell does not have', () => {
    const station = start(DOCK)
    expect(() => station.inject({ kind: 'stuck-sensor', tag: 'NoSuchSensor', value: true })).toThrow(
      /No Mechanism owns/,
    )
  })

  it('stops lying when it is repaired', () => {
    const station = start(DOCK)
    station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: false })
    station.advanceByMs(2000)
    expect(station.read('DockInSensor')).toBe(false)
    station.repair('DockInSensor')
    station.advanceByMs(5)
    expect(station.read('DockInSensor')).toBe(true)
    expect(station.injections()).toEqual([])
  })
})

describe('A slow valve', () => {
  const travelMs = (station: Station): number => {
    const startedAt = station.simTimeMs()
    while (station.read('DockInSensor') !== true && station.simTimeMs() - startedAt < 20_000) {
      station.advanceByMs(10)
    }
    return station.simTimeMs() - startedAt
  }

  it('takes the declared travel time when nothing is wrong', () => {
    const station = start(DOCK)
    const travel = travelMs(station)
    // 1200 ms declared: the seat closes at 98 % of the stroke, a little earlier.
    expect(travel).toBeGreaterThan(700)
    expect(travel).toBeLessThan(1300)
  })

  it('takes proportionally longer when the valve is slow', () => {
    const normal = travelMs(start(DOCK))
    const station = start(DOCK)
    station.inject({ kind: 'slow-valve', tag: 'DockCmd', factor: 4 })
    const slow = travelMs(station)
    // A longer stroke, not a broken one: the profile is the same shape, so the
    // seat closes four times later, to within a Scan.
    expect(slow / normal).toBeGreaterThan(3.8)
    expect(slow / normal).toBeLessThan(4.2)
  })

  it('refuses a factor that would make the valve faster or freeze it', () => {
    const station = start(DOCK)
    expect(() => station.inject({ kind: 'slow-valve', tag: 'DockCmd', factor: 0 })).toThrow(/factor/)
    expect(() => station.inject({ kind: 'slow-valve', tag: 'DockCmd', factor: -2 })).toThrow(/factor/)
  })
})

describe('A vacuum leak', () => {
  const PUMP = 'PumpCmd := TRUE;\nGasOn := FALSE;\nThrottleCmd := 100.0;\nPressureMbar := 0.0;\n'

  it('leaves a pumpdown short of the pressure it should reach', () => {
    const station = start(PUMP)
    station.advanceByMs(12_000)
    // No leak: 40 L/s on 40 L reaches the base pressure in a few seconds.
    expect(Number(station.read('ChamberPressure'))).toBeLessThan(0.02)

    const leaking = start(PUMP)
    // A 650 sccm leak is 0.206 mbar at full pump speed: a pressure the pump
    // cannot beat, which is exactly what a real leak looks like.
    leaking.inject({ kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 650 })
    leaking.advanceByMs(12_000)
    const pressure = Number(leaking.read('ChamberPressure'))
    expect(pressure).toBeGreaterThan(0.19)
    expect(pressure).toBeLessThan(0.24)
  })

  it('is gone once it is repaired', () => {
    const station = start(PUMP)
    station.inject({ kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 650 })
    station.advanceByMs(8000)
    expect(Number(station.read('ChamberPressure'))).toBeGreaterThan(0.19)
    station.repair('PressureRaw')
    station.advanceByMs(6000)
    expect(Number(station.read('ChamberPressure'))).toBeLessThan(0.05)
  })
})

describe('Injections', () => {
  it('are deterministic: the same fault at the same time gives the same run', () => {
    const run = (): unknown => {
      const station = start(DOCK + 'VacuumCmd := FALSE;\nPumpCmd := TRUE;\nThrottleCmd := 100.0;\n')
      station.advanceByMs(1200)
      station.inject({ kind: 'slow-valve', tag: 'DockCmd', factor: 6 })
      station.inject({ kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 400 })
      station.advanceByMs(4000)
      return station.snapshot().values
    }
    expect(run()).toEqual(run())
  })

  it('holds one fault per Tag, and survives a reset only as long as it is not cleared', () => {
    const station = start(DOCK)
    station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: false })
    station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: true })
    expect(station.injections()).toHaveLength(1)
    expect(station.injections()[0]).toEqual({ kind: 'stuck-sensor', tag: 'DockInSensor', value: true })

    station.reset()
    expect(station.injections()).toEqual([])
    // Reset put the machine back, fault included: the real switch reads again.
    expect(station.read('DockInSensor')).toBe(false)
    station.advanceByMs(2000)
    expect(station.read('DockInSensor')).toBe(true)
  })
})
