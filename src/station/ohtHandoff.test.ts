import { describe, expect, it } from 'vitest'
import { createStation, efemCell } from './index'
import type { Station } from './index'
import { OhtPhase, sCurve } from './mechanisms/ohtHandoff'

/**
 * A correct passive side. Written here rather than reused from Lab 2 so a Lab
 * edit cannot quietly change what these tests believe a handshake is.
 */
const PASSIVE = `
READY := DoorClosedSensor AND NOT ES;
L_REQ := READY AND NOT CarrierPresent AND NOT COMPT;
U_REQ := READY AND CarrierPresent AND NOT COMPT;
HO_AVBL := READY;
DoorOpenCmd := FALSE;
`

const stationWith = (source: string): Station => {
  const station = createStation(efemCell)
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
  return station
}

const phase = (station: Station): number => Number(station.read('OhtPhase'))
const real = (station: Station, tag: string): number => Number(station.read(tag))

/** Step until `done`, and fail with the Sim Time that was reached if it never is. */
const until = (station: Station, what: string, done: () => boolean, limitMs = 20_000): number => {
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < limitMs) {
    station.step(1)
    if (done()) return station.simTimeMs() - started
  }
  throw new Error(`'${what}' never happened within ${limitMs} ms; phase ${phase(station)}`)
}

describe('OHT handoff, active side', () => {
  it('dispatches a vehicle only when the port asks for one', () => {
    // No request, no dispatch: an idle port must not attract vehicles.
    const quiet = stationWith('READY := TRUE;\nL_REQ := FALSE;\nU_REQ := FALSE;\nHO_AVBL := TRUE;\n')
    quiet.step(200)
    expect(phase(quiet)).toBe(OhtPhase.Idle)
    expect(real(quiet, 'VehiclePosition')).toBe(0)

    const asking = stationWith(PASSIVE)
    asking.step(20)
    expect(phase(asking)).toBe(OhtPhase.Arriving)
  })

  it('brings a carrier, waits for the permissives, and sets it down', () => {
    const station = stationWith(PASSIVE)

    // The vehicle arrives and holds VALID + TR_REQ with a carrier on the hoist.
    until(station, 'VALID', () => station.read('VALID') === true)
    expect(station.read('VALID')).toBe(true)
    expect(station.read('TR_REQ')).toBe(true)
    expect(station.read('CS_0')).toBe(true)
    expect(real(station, 'VehiclePosition')).toBe(1)

    until(station, 'TR_REQ', () => station.read('TR_REQ') === true)
    until(station, 'BUSY', () => station.read('BUSY') === true)

    until(station, 'COMPT', () => station.read('COMPT') === true)
    expect(station.read('COMPT')).toBe(true)
    expect(station.read('CarrierPresent')).toBe(true)
    expect(station.read('CS_0')).toBe(false)
    expect(station.read('BUSY')).toBe(false)
    expect(real(station, 'HoistPosition')).toBe(1)
    expect(station.read('HoistDownSensor')).toBe(true)
  })

  it('lets the vehicle go only after the request falls again', () => {
    // COMPT stays up while the passive side still holds L_REQ: that rising and
    // falling edge is the handshake's last beat, not decoration.
    const stubborn = stationWith(`
READY := TRUE;
L_REQ := TRUE;
U_REQ := FALSE;
HO_AVBL := TRUE;
`)
    until(stubborn, 'COMPT', () => stubborn.read('COMPT') === true)
    stubborn.step(300)
    expect(stubborn.read('COMPT')).toBe(true)
    expect(real(stubborn, 'VehiclePosition')).toBe(1)

    // ...and a passive side that never lets go is timed out and left behind.
    const waited = until(stubborn, 'HandoffTimeout', () => stubborn.read('HandoffTimeout') === true)
    expect(stubborn.read('COMPT')).toBe(false)
    expect(stubborn.read('HandoffTimeout')).toBe(true)
    expect(waited).toBeGreaterThan(500)
  })

  it('carries a delivered carrier away again when the port asks for an unload', () => {
    const station = stationWith(PASSIVE)
    until(station, 'delivery', () => station.read('CarrierPresent') === true, 20_000)
    // ...and the vehicle must come back for it: the same Program now sees a
    // carrier present and asks for it to be removed instead.
    until(station, 'unload begins', () => station.read('U_REQ') === true, 20_000)
    until(station, 'COMPT', () => station.read('COMPT') === true, 20_000)
    expect(station.read('CarrierPresent')).toBe(false)
    expect(station.read('CS_0')).toBe(true)
  })

  it('refuses to transfer without HO_AVBL and gives up after the timeout', () => {
    // L_REQ alone is not a handshake. The classic learner bug: ask, and assume.
    const station = stationWith(`
READY := TRUE;
L_REQ := TRUE;
U_REQ := FALSE;
HO_AVBL := FALSE;
`)
    until(station, 'VALID', () => station.read('VALID') === true)
    station.step(300)
    expect(station.read('BUSY')).toBe(false)
    expect(station.read('CarrierPresent')).toBe(false)

    until(station, 'HandoffTimeout', () => station.read('HandoffTimeout') === true)
    expect(station.read('VALID')).toBe(false)
    expect(station.read('TR_REQ')).toBe(false)
    // The carrier goes home with the vehicle instead of being dropped on a port
    // that never said it was ready.
    expect(station.read('CarrierPresent')).toBe(false)
    // This Program keeps asking, so the Cell re-dispatches at once; what must be
    // true is that the carrier went home instead of being left on the port.
    until(station, 'home again', () => real(station, 'VehiclePosition') < 0.001 && real(station, 'HoistPosition') < 0.001)
    expect(station.read('CarrierPresent')).toBe(false)
    expect(station.read('CS_0')).toBe(true)
  })

  it('freezes the hoist where it is when ES drops, and completes nothing', () => {
    const station = stationWith(PASSIVE)
    until(station, 'hoist lowering', () => station.read('BUSY') === true && real(station, 'HoistPosition') > 0.4)

    station.force('ES', true)
    const frozen = real(station, 'HoistPosition')
    station.step(200)
    expect(real(station, 'HoistPosition')).toBe(frozen)
    expect(station.read('BUSY')).toBe(false)
    expect(station.read('VALID')).toBe(false)
    expect(station.read('TR_REQ')).toBe(false)
    expect(station.read('CarrierPresent')).toBe(false)
    expect(phase(station)).toBe(OhtPhase.Aborting)

    // Once the emergency stop clears the machine tidies itself away, still
    // without transferring a carrier through a half-finished handshake.
    station.release('ES')
    station.step(1)
    // This Program keeps asking, so the Cell re-dispatches at once; what must be
    // true is that the carrier went home instead of being left on the port.
    until(station, 'home again', () => real(station, 'VehiclePosition') < 0.001 && real(station, 'HoistPosition') < 0.001)
    expect(station.read('CarrierPresent')).toBe(false)
    // The carrier is back on the vehicle, not stranded over a port that
    // emergency-stopped mid-handshake.
    expect(station.read('CS_0')).toBe(true)
  })

  it('is deterministic to the millisecond', () => {
    const one = stationWith(PASSIVE)
    const two = stationWith(PASSIVE)
    one.step(400)
    two.step(400)
    expect(one.snapshot().values).toEqual(two.snapshot().values)
  })
})

describe('sCurve', () => {
  it('starts and ends at rest, exactly on its ends', () => {
    expect(sCurve(0)).toBe(0)
    expect(sCurve(1)).toBe(1)
    expect(sCurve(0.5)).toBe(0.5)
    // Zero velocity at both ends is what makes the rail move start and stop
    // without a step change the eye catches.
    expect(sCurve(0.01)).toBeLessThan(0.001)
    expect(sCurve(0.99)).toBeGreaterThan(0.999)
  })

  it('never goes backwards and never overshoots', () => {
    let previous = -1
    for (let i = 0; i <= 100; i += 1) {
      const value = sCurve(i / 100)
      expect(value).toBeGreaterThanOrEqual(previous)
      expect(value).toBeLessThanOrEqual(1)
      previous = value
    }
  })

  it('clamps outside its range instead of overshooting a hard end stop', () => {
    expect(sCurve(-3)).toBe(0)
    expect(sCurve(7)).toBe(1)
  })
})
