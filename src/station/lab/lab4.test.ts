import { describe, expect, it } from 'vitest'
import { createStation, efemCell, gradeLab, lab4 } from '../index'
import type { FoupContent, Station } from '../index'
import { withFoup } from '../cells/foup'

/**
 * Lab 4 is about memory. The Grader can only ever check the Program it is given,
 * so these tests check the machine underneath: that the sensor really does sweep
 * one slot at a time and forget, that a cross-slotted wafer really does read as
 * two readings of one wafer, and that the Cases which claim to catch a Program
 * counting readings really do catch one.
 */
const loaded = (source: string, foup?: FoupContent): Station => {
  const station = createStation(withFoup(efemCell, foup ?? null))
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
  return station
}

/** Run until the sweep reports done, and return what the Program made of it. */
function mapCarrier(station: Station, limitMs = 12_000) {
  station.force('CarrierPresent', true)
  station.force('LoadStart', true)
  const started = station.simTimeMs()
  while (station.simTimeMs() - started < limitMs && station.read('MapDone') !== true) station.step(1)
  return {
    slots: station.read('SlotMap') as readonly boolean[],
    wafers: Number(station.read('WaferCount')),
    cross: station.read('MapCross'),
    mapped: station.read('MapDone'),
    ready: station.read('CarrierReady'),
    simTimeMs: station.simTimeMs(),
  }
}

const slotsOf = (map: readonly boolean[]): number[] =>
  map.flatMap((occupied, index) => (occupied ? [index + 1] : []))

describe('Lab 4 machine: the mapping sensor and the map it feeds', () => {
  it('maps a full carrier as 25 wafers, and takes about a sweep to do it', () => {
    const result = mapCarrier(loaded(lab4.reference))
    expect(result.mapped).toBe(true)
    expect(result.wafers).toBe(25)
    expect(slotsOf(result.slots)).toEqual(Array.from({ length: 25 }, (_, index) => index + 1))
    // The sweep rides the 800 ms door, so a map that appears in one Scan is a map
    // that was never read off a moving sensor.
    expect(result.simTimeMs).toBeGreaterThan(1500)
  })

  it('maps a sparse carrier at exactly the slots that hold a wafer', () => {
    const result = mapCarrier(loaded(lab4.reference, { slots: [1, 7, 13, 25], skewed: null }))
    expect(slotsOf(result.slots)).toEqual([1, 7, 13, 25])
    expect(result.wafers).toBe(4)
    expect(result.ready).toBe(true)
  })

  it('counts a cross-slotted wafer once and refuses the carrier', () => {
    const result = mapCarrier(
      loaded(lab4.reference, {
        slots: [...Array.from({ length: 14 }, (_, index) => index + 1), ...Array.from({ length: 11 }, (_, index) => index + 15)],
        skewed: 13,
      }),
    )
    // 25 slots read as material, 24 wafers are there, and one of them is lying down.
    expect(result.slots.filter(Boolean)).toHaveLength(25)
    expect(result.wafers).toBe(24)
    expect(result.cross).toBe(true)
    expect(result.ready).toBe(false)
  })

  it('reports an empty carrier as mapped, empty and available', () => {
    const result = mapCarrier(loaded(lab4.reference, { slots: [], skewed: null }))
    expect(result.mapped).toBe(true)
    expect(result.wafers).toBe(0)
    expect(result.slots.filter(Boolean)).toHaveLength(0)
    expect(result.ready).toBe(true)
  })

  it('gives the second carrier its own map, not the sum of both', () => {
    const station = loaded(lab4.reference, { slots: [2, 9], skewed: null })
    expect(mapCarrier(station).wafers).toBe(2)

    station.force('LoadStart', false)
    station.force('UnloadStart', true)
    const unloading = station.simTimeMs()
    while (station.simTimeMs() - unloading < 12_000 && station.read('SequenceStep') !== 0) station.step(1)
    station.force('UnloadStart', false)
    station.step(20)
    station.force('LoadStart', true)

    const second = station.simTimeMs()
    while (station.simTimeMs() - second < 12_000 && station.read('SequenceStep') !== 40) station.step(1)
    expect(station.read('WaferCount')).toBe(2)
    expect(slotsOf(station.read('SlotMap') as readonly boolean[])).toEqual([2, 9])
  })
})

describe('Lab 4 grading: the Cases have teeth', () => {
  it('passes its own reference', () => {
    const grade = gradeLab(lab4, lab4.reference)
    expect(grade.diagnostics).toBeNull()
    expect(grade.cases.filter((result) => !result.passed)).toEqual([])
    expect(grade.passed).toBe(true)
  })

  it('fails a Program that counts readings instead of wafers', () => {
    // The sensor sits on a slot for three Scans. This is the Program that mistake
    // makes: every Scan it sees a wafer, so every Scan it counts one.
    const counting = lab4.reference.replace(
      'IF MapSlot > 0 AND MapWafer AND NOT SlotMap[MapSlot] THEN',
      'IF MapSlot > 0 AND MapWafer THEN',
    )
    const grade = gradeLab(lab4, counting)
    expect(grade.passed).toBe(false)
    const full = grade.cases.find((result) => result.id === 'full-foup-maps')
    expect(full?.failure?.tag).toBe('WaferCount')
    expect(full?.failure?.message).toContain('25')
  })

  it('fails a Program that never clears the map between carriers', () => {
    const hoarding = lab4.reference.replace(
      `IF MapSlot = 1 THEN
  FOR MapIndex := 1 TO 25 DO
    SlotMap[MapIndex] := FALSE;
  END_FOR;
  WaferCount := 0;
  MapCross := FALSE;
  MapDone := FALSE;
END_IF;`,
      'MapDone := MapSweepDone;',
    )
    const grade = gradeLab(lab4, hoarding)
    const again = grade.cases.find((result) => result.id === 'remapping-does-not-double-count')
    expect(again?.passed).toBe(false)
    expect(again?.failure?.tag).toBe('WaferCount')
  })

  it('fails a Program that ignores the cross-slot flag', () => {
    const blind = lab4.reference.replace(
      `  IF MapSkewed THEN
    MapCross := TRUE;
  ELSE
    WaferCount := WaferCount + 1;
  END_IF;`,
      '  WaferCount := WaferCount + 1;',
    )
    const grade = gradeLab(lab4, blind)
    const cross = grade.cases.find((result) => result.id === 'cross-slotted-is-flagged')
    expect(cross?.passed).toBe(false)
    expect(['WaferCount', 'MapCross']).toContain(cross?.failure?.tag)
  })

  it('fails a Program that will not say a carrier is ready until it has found a wafer', () => {
    const pessimistic = lab4.reference.replace(
      'CarrierReady := MapDone AND NOT MapCross AND NOT SequenceFault;',
      'CarrierReady := MapDone AND NOT MapCross AND WaferCount > 0 AND NOT SequenceFault;',
    )
    const grade = gradeLab(lab4, pessimistic)
    const empty = grade.cases.find((result) => result.id === 'empty-foup-is-an-answer')
    expect(empty?.passed).toBe(false)
    expect(empty?.failure?.tag).toBe('CarrierReady')
  })

  it('stops a Program that writes outside the array, and names the bounds', () => {
    // Slot 1 minus one is slot 0, and there is no slot 0 in a 1..25 FOUP. The
    // engine refuses the write instead of quietly filling a slot that is not
    // there, which is the difference between a bad map and a corrupted one.
    const shifted = lab4.reference.replace('SlotMap[MapSlot] := TRUE;', 'SlotMap[MapSlot - 1] := TRUE;')
    const grade = gradeLab(lab4, shifted)
    const sparse = grade.cases.find((result) => result.id === 'sparse-foup-maps-exactly')
    expect(sparse?.passed).toBe(false)
    expect(sparse?.failure?.message).toContain('1 to 25')
  })

  it('reports which slot disagreed, not just that the map was wrong', () => {
    // Everything maps, including an extra slot 2 on a carrier whose slot 2 is
    // empty: the Case's whole-array check has to say which element it saw.
    const greedy = lab4.reference.replace(
      'IF MapSlot > 0 AND MapWafer AND NOT SlotMap[MapSlot] THEN',
      'IF MapSlot > 0 AND NOT SlotMap[MapSlot] THEN',
    )
    const grade = gradeLab(lab4, greedy)
    const empty = grade.cases.find((result) => result.id === 'empty-foup-is-an-answer')
    expect(empty?.passed).toBe(false)
    expect(empty?.failure?.tag).toBe('SlotMap')
    expect(empty?.failure?.actual).not.toBe(empty?.failure?.expected)
  })

  it('fails its starting Program on the Cases that matter, and says which', () => {
    const grade = gradeLab(lab4, lab4.starting)
    expect(grade.passed).toBe(false)
    const failing = grade.cases.filter((result) => !result.passed).map((result) => result.id)
    expect(failing).toEqual(
      expect.arrayContaining(['full-foup-maps', 'sparse-foup-maps-exactly', 'cross-slotted-is-flagged']),
    )
    // The empty carrier is the one a level-triggered Program passes, which is the
    // reason the empty Case is in the set: it proves nothing on its own.
    expect(grade.firstFailure?.tag).toBeTruthy()
  })
})
