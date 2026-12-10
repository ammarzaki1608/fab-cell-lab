import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import type { CellConfig, TagDecl } from './types'

/**
 * Arrays are what a wafer map is. The IEC form is `ARRAY[1..25] OF BOOL` — one
 * based, bounds in the declaration — and a learner who writes `SlotMap[1]` for
 * the first slot should not be silently one slot out. This cell exists only to
 * pin the bounds down.
 */
const tags: readonly TagDecl[] = [
  { name: 'Count', type: 'INT', direction: 'output' },
  { name: 'Slot', type: 'INT', direction: 'input' },
  /** IEC: ARRAY[1..25] OF BOOL */
  { name: 'SlotMap', type: 'BOOL', direction: 'output', arrayLength: 25, arrayFrom: 1 },
  /** The older default: no lower bound given, so 0-based. */
  { name: 'Recipe', type: 'INT', direction: 'output', arrayLength: 4 },
]

const cell: CellConfig = { name: 'arrays', tags, mechanisms: [], scanPeriodMs: 10, substepMs: 1 }

const load = (source: string) => {
  const station = createStation(cell)
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => d.message).join('\n'))
  return station
}

const diagnosticsOf = (source: string) => {
  const station = createStation(cell)
  const result = station.load(source)
  if (result.ok) throw new Error('expected diagnostics, but the program loaded')
  return result.diagnostics
}

describe('Array Tags with IEC bounds', () => {
  it('stores a BOOL array as booleans, not as 1s', () => {
    const station = load('SlotMap[1] := TRUE;')
    station.step(1)
    expect(station.read('SlotMap')).toEqual([true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false])
  })

  it('treats the declared lower bound as the first slot and the upper as the last', () => {
    const station = load('SlotMap[1] := TRUE;\nSlotMap[25] := TRUE;')
    station.step(1)
    const map = station.read('SlotMap') as readonly boolean[]
    expect(map[0]).toBe(true)
    expect(map[24]).toBe(true)
    expect(map.filter(Boolean)).toHaveLength(2)
  })

  it('faults on index 0 of a 1-based array, and names the real bounds', () => {
    const station = load('SlotMap[0] := TRUE;')
    station.step(1)
    expect(station.fault()?.message).toContain('1 to 25')
  })

  it('faults one past the top of the array', () => {
    const station = load('SlotMap[26] := TRUE;')
    station.step(1)
    expect(station.fault()?.message).toContain('1 to 25')
  })

  it('reads an element in a condition without a cast', () => {
    const station = load('IF SlotMap[3] THEN Count := 1; ELSE Count := 2; END_IF;')
    station.step(1)
    expect(station.read('Count')).toBe(2)
  })

  it('lets a FOR loop walk the slots from the lower bound', () => {
    const station = load(`FOR Count := 1 TO 25 DO
  SlotMap[Count] := TRUE;
END_FOR;`)
    station.step(1)
    const map = station.read('SlotMap') as readonly boolean[]
    expect(map.every((slot) => slot === true)).toBe(true)
  })

  it('indexes with a Tag, not only with a literal', () => {
    const station = load('SlotMap[Slot] := TRUE;')
    station.setInput('Slot', 7)
    station.step(2)
    const map = station.read('SlotMap') as readonly boolean[]
    expect(map[6]).toBe(true)
    expect(map.filter(Boolean)).toHaveLength(1)
  })

  it('keeps a 0-based array 0-based when no lower bound is declared', () => {
    const station = load('Recipe[0] := 9;')
    station.step(1)
    expect(station.read('Recipe')).toEqual([9, 0, 0, 0])
  })

  it('will not take a whole array as a value for one element', () => {
    const [diagnostic] = diagnosticsOf('SlotMap[1] := Recipe;')
    expect(diagnostic?.message).toContain('Index it')
  })

  it('names the lower bound in the "index it" hint', () => {
    const [diagnostic] = diagnosticsOf('SlotMap := TRUE;')
    expect(diagnostic?.message).toContain('SlotMap[1]')
  })

  it('refuses a non-INT index at load time, not at run time', () => {
    const [diagnostic] = diagnosticsOf('SlotMap[TRUE] := TRUE;')
    expect(diagnostic?.message).toContain('INT')
  })
})
