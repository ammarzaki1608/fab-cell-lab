import { describe, expect, it } from 'vitest'
import { createStation, efemCell, gradeLab, lab5 } from '../index'
import type { Station } from '../index'
import { withFoup } from '../cells/foup'

/**
 * Lab 5 is about the state the tool reports, so these tests watch the state: how
 * long Productive really lasts, whether a second lot needs a second command, and
 * whether the Cases catch the mistakes a Program makes when it writes E10State
 * from two places. Everything here goes through the Station, never the AST.
 */
const FULL = { slots: Array.from({ length: 25 }, (_, index) => index + 1), skewed: null }

const loaded = (source: string = lab5.reference): Station => {
  const station = createStation(withFoup(efemCell, null))
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
  return station
}

/** Put a mapped carrier under the robot, the way a host and an OHT would. */
function mappedCarrier(station: Station): void {
  station.useFoup(FULL)
  station.force('CarrierPresent', true)
  station.force('LoadStart', true)
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < 12_000 && station.read('CarrierReady') !== true) station.step(1)
  expect(station.read('CarrierReady')).toBe(true)
}

const START = 5
const STANDBY = 4

/** Run Scans until the Tag holds the value, and return how long that took. */
function until(station: Station, tag: string, value: unknown, limitMs = 12_000): number {
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < limitMs && station.read(tag) !== value) station.step(1)
  return station.simTimeMs() - started
}

describe('Lab 5 machine: the E10 state the tool reports', () => {
  it('comes up in Standby, not in the state a fresh INT happens to hold', () => {
    const station = loaded()
    station.step(5)
    expect(station.read('E10State')).toBe(STANDBY)
    expect(station.read('LotActive')).toBe(false)
  })

  it('is Productive only while the lot runs, and Productive lasts the recipe time', () => {
    const station = loaded()
    station.step(2)
    mappedCarrier(station)

    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    station.step(1)
    expect(station.read('E10State')).toBe(START)

    // Recipe 1 is T#2s. Productive must end when the timer says so, not when the
    // Case stops looking: that is the difference between a state and a hope.
    const productiveMs = until(station, 'E10State', STANDBY)
    expect(productiveMs).toBeGreaterThan(1800)
    expect(productiveMs).toBeLessThan(2300)
    expect(station.read('LotActive')).toBe(false)
    expect(station.read('LotsDone')).toBe(1)
  })

  it('needs a second START LOT for a second lot, because a command is an edge', () => {
    const station = loaded()
    station.step(2)
    mappedCarrier(station)
    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    station.step(1)
    until(station, 'E10State', STANDBY)

    // The host still holds START LOT high. A level-triggered machine starts again
    // here, and the tool runs lot after lot with nobody asking for one.
    for (let index = 0; index < 200; index += 1) station.step(1)
    expect(station.read('E10State')).toBe(STANDBY)
    expect(station.read('LotsDone')).toBe(1)

    station.force('HostStartLot', false)
    station.step(2)
    station.force('HostStartLot', true)
    station.step(1)
    expect(station.read('E10State')).toBe(START)
    until(station, 'E10State', STANDBY)
    expect(station.read('LotsDone')).toBe(2)
  })

  it('reports an E-stop as Unscheduled Downtime and waits for a reset', () => {
    const station = loaded()
    station.step(2)
    mappedCarrier(station)
    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    station.step(1)
    expect(station.read('E10State')).toBe(START)

    station.force('ES', true)
    station.step(1)
    expect(station.read('E10State')).toBe(1)
    expect(station.read('LotActive')).toBe(false)

    // Releasing the E-stop is not a repair: somebody has to acknowledge it.
    station.force('ES', false)
    for (let index = 0; index < 100; index += 1) station.step(1)
    expect(station.read('E10State')).toBe(1)

    station.force('ResetBtn', true)
    station.step(1)
    expect(station.read('E10State')).toBe(STANDBY)
  })

  it('downloads a recipe into its setpoints, and finishes the lot on the old one', () => {
    const station = loaded()
    station.step(2)
    expect(station.read('RecipeLoaded')).toBe(1)
    expect(station.read('ProcessTime')).toBe(2000)

    mappedCarrier(station)
    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    station.step(1)
    expect(station.read('E10State')).toBe(START)

    // A download is not a live edit: the running lot keeps the recipe it started on.
    station.force('HostRecipe', 3)
    for (let index = 0; index < 50; index += 1) station.step(1)
    expect(station.read('RecipeLoaded')).toBe(1)
    expect(station.read('ProcessTime')).toBe(2000)

    until(station, 'E10State', STANDBY)
    station.step(2)
    expect(station.read('RecipeLoaded')).toBe(3)
    expect(station.read('ProcessTime')).toBe(6000)
    expect(station.read('WaferTarget')).toBe(25)
  })

  it('makes maintenance Scheduled Downtime, and refuses to run a lot in it', () => {
    const station = loaded()
    station.step(2)
    station.force('HostMode', 2)
    station.step(2)
    expect(station.read('E10State')).toBe(2)

    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    for (let index = 0; index < 100; index += 1) station.step(1)
    expect(station.read('E10State')).toBe(2)
    expect(station.read('LotsDone')).toBe(0)

    station.force('HostMode', 0)
    station.step(1)
    expect(station.read('E10State')).toBe(STANDBY)
  })

  it('starts nothing until the carrier is ready, however hard the host asks', () => {
    const station = loaded()
    station.step(2)
    station.force('HostCarrierIn', true)
    station.force('HostStartLot', true)
    for (let index = 0; index < 200; index += 1) station.step(1)
    expect(station.read('E10State')).toBe(STANDBY)
    expect(station.read('StartPermissive')).toBe(false)
  })
})

describe('Lab 5 grading: the Cases have teeth', () => {
  it('passes its own reference', () => {
    const grade = gradeLab(lab5, lab5.reference)
    expect(grade.diagnostics).toBeNull()
    expect(grade.cases.filter((result) => !result.passed)).toEqual([])
    expect(grade.passed).toBe(true)
  })

  it('fails a Program with two writers to E10State', () => {
    // The classic: the machine is right, and a fault handler somewhere else says
    // Standby. The last writer wins, so a faulted tool reports a healthy state.
    const twoWriters = lab5.reference.replace(
      `IF Faulted THEN
  E10State := UnscheduledDowntime;
  LotActive := FALSE;
END_IF;`,
      `IF Faulted THEN
  E10State := Standby;
  LotActive := FALSE;
END_IF;`,
    )
    const grade = gradeLab(lab5, twoWriters)
    const fault = grade.cases.find((result) => result.id === 'fault-is-unscheduled-downtime')
    expect(fault?.passed).toBe(false)
    expect(fault?.failure?.tag).toBe('E10State')
  })

  it('fails a Program that starts a lot on the level instead of the edge', () => {
    const level = lab5.reference.replace(
      'ELSIF StartTrigger.Q AND StartPermissive THEN',
      'ELSIF HostStartLot AND StartPermissive THEN',
    )
    const grade = gradeLab(lab5, level)
    const done = grade.cases.find((result) => result.id === 'lot-completes-back-to-standby')
    expect(done?.passed).toBe(false)
    // It leaves Standby for a second lot the host never asked for.
    expect(done?.failure?.tag).toBe('E10State')
    expect(done?.failure?.message).toContain('second lot')
  })

  it('fails a Program that lets the recipe change under a running lot', () => {
    const live = lab5.reference.replace(
      'IF HostRecipe >= 1 AND HostRecipe <= 3 AND E10State <> Productive THEN',
      'IF HostRecipe >= 1 AND HostRecipe <= 3 THEN',
    )
    const grade = gradeLab(lab5, live)
    const frozen = grade.cases.find((result) => result.id === 'recipe-is-frozen-during-a-lot')
    expect(frozen?.passed).toBe(false)
    expect(['ProcessTime', 'RecipeLoaded']).toContain(frozen?.failure?.tag)
  })

  it('fails a Program that calls maintenance Standby', () => {
    // Folding every non-productive minute into Standby is how a tool reports 99 %
    // availability while it is being serviced.
    const optimistic = lab5.reference.replace(
      `    ELSIF HostMode = MaintenanceMode THEN
      E10State := ScheduledDowntime;`,
      `    ELSIF HostMode = MaintenanceMode THEN
      E10State := Standby;`,
    )
    const grade = gradeLab(lab5, optimistic)
    const maintenance = grade.cases.find((result) => result.id === 'maintenance-is-scheduled-downtime')
    expect(maintenance?.passed).toBe(false)
    expect(maintenance?.failure?.tag).toBe('E10State')
  })

  it('fails a Program that starts a lot without the host asking for the carrier', () => {
    const trusting = lab5.reference.replace(
      `StartPermissive := HostCarrierIn
  AND CarrierReady`,
      `StartPermissive := CarrierReady`,
    )
    const grade = gradeLab(lab5, trusting)
    const wrong = grade.cases.find((result) => result.id === 'wrong-carrier-is-refused')
    expect(wrong?.passed).toBe(false)
    expect(wrong?.failure?.tag).toBe('E10State')
  })

  it('fails a Program that counts a lot per Scan instead of per lot', () => {
    const counting = lab5.reference.replace(
      `    ELSIF LotTimer.Q THEN
      LotsDone := LotsDone + 1;`,
      `    ELSIF LotTimer.Q THEN
      LotsDone := LotsDone + 1;
      LotsDone := LotsDone + 1;`,
    )
    const grade = gradeLab(lab5, counting)
    const done = grade.cases.find((result) => result.id === 'lot-completes-back-to-standby')
    expect(done?.passed).toBe(false)
    expect(done?.failure?.tag).toBe('LotsDone')
  })

  it('fails its starting Program on the Cases that matter, and says which', () => {
    const grade = gradeLab(lab5, lab5.starting)
    expect(grade.passed).toBe(false)
    const failing = grade.cases.filter((result) => !result.passed).map((result) => result.id)
    expect(failing).toEqual(
      expect.arrayContaining([
        'comes-up-in-standby',
        'lot-completes-back-to-standby',
        'fault-is-unscheduled-downtime',
        'recipe-is-frozen-during-a-lot',
        'maintenance-is-scheduled-downtime',
        'wrong-carrier-is-refused',
      ]),
    )
    // The one it does pass is the recipe download, because copying an INT is the
    // one thing the naive Program does: proof that a passing Case proves nothing
    // on its own.
    expect(grade.cases.filter((result) => result.passed).map((result) => result.id)).toEqual([
      'recipe-writes-its-presets',
    ])
  })
})
