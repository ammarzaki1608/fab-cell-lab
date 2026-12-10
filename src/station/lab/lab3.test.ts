import { describe, expect, it } from 'vitest'
import { createStation, efemCell, gradeLab, lab3 } from '../index'
import type { Station } from '../index'

/**
 * Lab 3 is about order. The Grader can only ever check the Program it is given,
 * so these tests check the *machine*: that a correct Program really does clamp,
 * dock and open in that order, in time, on a Station — and that the Case that
 * claims to catch a wrong order really does catch one.
 */
const loaded = (source: string): Station => {
  const station = createStation(efemCell)
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
  return station
}

/** Sim Time at which each Tag first held TRUE, watching until `limitMs`. */
const firstTrue = (station: Station, tags: readonly string[], limitMs = 20_000): Map<string, number> => {
  const seen = new Map<string, number>()
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < limitMs && seen.size < tags.length) {
    station.step(1)
    for (const tag of tags) {
      if (!seen.has(tag) && station.read(tag) === true) seen.set(tag, station.simTimeMs())
    }
  }
  return seen
}

describe('Lab 3 machine: the load port really does sequence', () => {
  it('clamps, then docks, then opens — each after the one before, none instantly', () => {
    const station = loaded(lab3.reference)
    station.force('CarrierPresent', true)
    station.force('LoadStart', true)

    const times = firstTrue(station, ['ClampClosedSensor', 'DockInSensor', 'DoorOpenSensor'])
    const clamp = times.get('ClampClosedSensor') ?? Number.POSITIVE_INFINITY
    const dock = times.get('DockInSensor') ?? Number.POSITIVE_INFINITY
    const door = times.get('DoorOpenSensor') ?? Number.POSITIVE_INFINITY

    expect(clamp).toBeLessThan(dock)
    expect(dock).toBeLessThan(door)
    // Every actuator takes real time. A machine that clamps in one Scan makes
    // the whole lesson ("wait for the sensor") meaningless.
    expect(clamp).toBeGreaterThan(100)
    expect(dock).toBeGreaterThan(500)
    expect(door).toBeGreaterThan(500)
    // And the whole load is within the watchdogs a learner has to write.
    expect(door).toBeLessThan(4000)
  })

  it('unloads in the exact reverse order, and only after the doors are shut', () => {
    const station = loaded(lab3.reference)
    station.force('CarrierPresent', true)
    station.force('LoadStart', true)
    firstTrue(station, ['DoorOpenSensor'])

    station.force('LoadStart', false)
    station.force('UnloadStart', true)
    // Watch the departure of each sensor: door first, then dock, then clamp.
    const closedAt = firstTrue(station, ['DoorClosedSensor'], 5000).get('DoorClosedSensor') ?? -1
    const dockOut = firstTrue(station, ['DockOutSensor'], 5000).get('DockOutSensor') ?? -1
    const clampOpen = firstTrue(station, ['ClampOpenSensor'], 5000).get('ClampOpenSensor') ?? -1

    expect(closedAt).toBeGreaterThanOrEqual(0)
    expect(closedAt).toBeLessThan(dockOut)
    expect(dockOut).toBeLessThan(clampOpen)
    // Back at Idle, ready for the next carrier.
    expect(Number(station.read('SequenceStep'))).toBe(0)
  })

  it('holds the doors open while loaded, against its own defaults', () => {
    // The bug this test exists for: with commands defaulted to FALSE above the
    // CASE, a step that forgets to re-assert one silently undoes the machine.
    // Here the door closed on a loaded carrier and the wafers went unreachable.
    const station = loaded(lab3.reference)
    station.force('CarrierPresent', true)
    station.force('LoadStart', true)
    firstTrue(station, ['DoorOpenSensor'])
    for (let scan = 0; scan < 300; scan += 1) {
      station.step(1)
      expect(station.read('SequenceStep')).toBe(40)
      expect(station.read('DoorOpenSensor')).toBe(true)
      expect(station.read('ClampClosedSensor')).toBe(true)
      expect(station.read('DockInSensor')).toBe(true)
    }
  })

  it('a step that never confirms times out instead of hanging', () => {
    const station = loaded(lab3.reference)
    station.force('CarrierPresent', true)
    station.force('ClampClosedSensor', false)
    station.force('LoadStart', true)

    const faulted = firstTrue(station, ['SequenceFault'], 8000).get('SequenceFault') ?? -1
    expect(faulted).toBeGreaterThan(2000)
    expect(faulted).toBeLessThan(4000)
    expect(Number(station.read('SequenceStep'))).toBe(90)
    // Faulted means idle: no dock, no door, nothing to walk into.
    expect(station.read('DockCmd')).toBe(false)
    expect(station.read('DoorOpenCmd')).toBe(false)
  })
})

describe('Lab 3 Grader: the order Cases have teeth', () => {
  const docksFirst = `(* Dock before clamping: the carrier is not held, but the plate moves. *)
ClampCmd := FALSE;
DockCmd := LoadStart;
DoorOpenCmd := LoadStart;
SequenceStep := 20;
SequenceFault := FALSE;
`

  it('catches a Program that docks before it clamps', () => {
    const grade = gradeLab(lab3, docksFirst)
    const result = grade.cases.find((testCase) => testCase.id === 'load-in-order')
    expect(result?.passed).toBe(false)
    const failure = result?.failure
    expect(failure?.tag).toBe('DockCmd')
    expect(failure?.expected).toBe('never TRUE while ClampClosedSensor is FALSE')
  })

  it('catches a Program that opens the door on an undocked carrier', () => {
    const grade = gradeLab(lab3, docksFirst)
    const result = grade.cases.find((testCase) => testCase.id === 'no-door-before-dock')
    expect(result?.passed).toBe(false)
    expect(result?.failure?.tag).toBe('DoorOpenSensor')
  })
})
