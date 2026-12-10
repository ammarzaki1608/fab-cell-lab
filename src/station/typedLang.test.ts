import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import type { CellConfig, TagDecl } from './types'

/** A cell with nothing moving, so these tests are about the language alone. */
const tags: readonly TagDecl[] = [
  { name: 'Start', type: 'BOOL', direction: 'input' },
  { name: 'Count', type: 'INT', direction: 'output' },
  { name: 'Total', type: 'DINT', direction: 'output' },
  { name: 'Speed', type: 'REAL', direction: 'output' },
  { name: 'Elapsed', type: 'TIME', direction: 'output' },
  { name: 'Flag', type: 'BOOL', direction: 'output' },
  { name: 'Recipe', type: 'INT', direction: 'output', arrayLength: 4 },
]

const cell: CellConfig = { name: 'typed', tags, mechanisms: [], scanPeriodMs: 10, substepMs: 1 }

const load = (source: string) => {
  const station = createStation(cell)
  const result = station.load(source)
  return { station, result }
}

const diagnosticsOf = (source: string) => {
  const { result } = load(source)
  if (result.ok) throw new Error('expected diagnostics, but the program loaded')
  return result.diagnostics
}

describe('Typed Structured Text: numbers and widening', () => {
  it('widens INT into DINT and REAL without complaint', () => {
    const { result } = load('Count := 7;\nTotal := Count;\nSpeed := Total;')
    expect(result.ok).toBe(true)
  })

  it('refuses to narrow REAL into INT, and says how to fix it', () => {
    const [diagnostic] = diagnosticsOf('Speed := 1.5;\nCount := Speed;')
    expect(diagnostic?.message).toContain('REAL')
    expect(diagnostic?.message).toContain('INT(')
  })

  it('narrows when the conversion is explicit', () => {
    const { station, result } = load('Count := INT(3.9);')
    expect(result.ok).toBe(true)
    station.step(1)
    expect(station.read('Count')).toBe(3)
  })

  it('keeps INT division integral, the way IEC does', () => {
    const { station } = load('Count := 7 / 2;\nSpeed := 7 / 2.0;')
    station.step(1)
    expect(station.read('Count')).toBe(3)
    expect(station.read('Speed')).toBe(3.5)
  })

  it('treats a mixed comparison as one numeric type', () => {
    const { station } = load('Flag := 1 < 1.5;')
    station.step(1)
    expect(station.read('Flag')).toBe(true)
  })

  it('rejects arithmetic on BOOL', () => {
    const [diagnostic] = diagnosticsOf('Count := Start + 1;')
    expect(diagnostic?.message).toContain('BOOL')
  })
})

describe('Typed Structured Text: TIME', () => {
  it('adds T# literals into milliseconds', () => {
    const { station } = load('Elapsed := T#1s + T#500ms;')
    station.step(1)
    expect(station.read('Elapsed')).toBe(1500)
  })

  it('reads minutes and hours', () => {
    const { station } = load('Elapsed := T#1h + T#2m + T#3s;')
    station.step(1)
    expect(station.read('Elapsed')).toBe(3_723_000)
  })

  it('will not mix TIME with a plain number', () => {
    const [diagnostic] = diagnosticsOf('Elapsed := T#1s + 5;')
    expect(diagnostic?.message).toContain('TIME')
  })
})

describe('Typed Structured Text: arrays', () => {
  it('reads and writes one element', () => {
    const { station } = load('Recipe[0] := 5;\nRecipe[1] := Recipe[0] + 1;')
    station.step(1)
    expect(station.snapshot().values.Recipe).toEqual([5, 6, 0, 0])
  })

  it('catches an index that is not a whole number', () => {
    const [diagnostic] = diagnosticsOf('Recipe[0.5] := 1;')
    expect(diagnostic?.message).toContain('INT')
  })

  it('catches an index outside the array', () => {
    const faults = load('Recipe[9] := 1;')
    faults.station.step(1)
    expect(faults.station.fault()?.message).toContain('outside')
  })

  it('refuses to assign a whole array', () => {
    const [diagnostic] = diagnosticsOf('Recipe := 1;')
    expect(diagnostic?.message).toContain('array')
  })
})

describe('Typed Structured Text: control flow', () => {
  it('runs the first true branch of IF/ELSIF/ELSE', () => {
    const { station } = load(`IF Count > 10 THEN
  Total := 1;
ELSIF Count > 5 THEN
  Total := 2;
ELSE
  Total := 3;
END_IF;`)
    station.step(1)
    expect(station.read('Total')).toBe(3)

    const second = load('Count := 7;')
    second.station.step(1)
    second.station.load(`IF Count > 10 THEN
  Total := 1;
ELSIF Count > 5 THEN
  Total := 2;
ELSE
  Total := 3;
END_IF;`)
    second.station.step(1)
    expect(second.station.read('Total')).toBe(2)
  })

  it('wants a BOOL condition', () => {
    const [diagnostic] = diagnosticsOf('IF Count THEN\n  Flag := TRUE;\nEND_IF;')
    expect(diagnostic?.message).toContain('BOOL')
  })

  it('selects a CASE branch, including the ELSE', () => {
    const { station } = load('Count := 2;\nSpeed := 0;\nCASE Count OF\n  1, 2: Speed := 1.5;\n  3: Speed := 2.5;\nELSE\n  Speed := 9;\nEND_CASE;')
    station.step(1)
    expect(station.read('Speed')).toBe(1.5)
  })

  it('counts a FOR loop, and honours BY', () => {
    const { station } = load('Total := 0;\nFOR Count := 1 TO 5 DO\n  Total := Total + Count;\nEND_FOR;')
    station.step(1)
    expect(station.read('Total')).toBe(15)

    const stepped = load('Total := 0;\nFOR Count := 0 TO 6 BY 2 DO\n  Total := Total + Count;\nEND_FOR;')
    stepped.station.step(1)
    expect(stepped.station.read('Total')).toBe(12)
  })

  it('counts down when BY is negative', () => {
    const { station } = load('Total := 0;\nFOR Count := 3 TO 1 BY -1 DO\n  Total := Total + Count;\nEND_FOR;')
    station.step(1)
    expect(station.read('Total')).toBe(6)
  })

  it('runs a WHILE loop', () => {
    const { station } = load('Count := 0;\nWHILE Count < 3 DO\n  Count := Count + 1;\nEND_WHILE;')
    station.step(1)
    expect(station.read('Count')).toBe(3)
  })
})

describe('Typed Structured Text: runtime faults instead of a frozen tab', () => {
  it('stops a WHILE loop that never ends and says so', () => {
    const { station } = load('WHILE TRUE DO\n  Count := Count + 1;\nEND_WHILE;')
    station.step(1)

    const fault = station.fault()
    expect(fault?.message).toContain('WHILE')
    expect(fault?.message).toContain('10000')
    expect(station.scanCount()).toBe(0)
  })

  it('stops a FOR loop that never ends', () => {
    const { station } = load('FOR Count := 1 TO 3 BY 0 DO\n  Total := Total + 1;\nEND_FOR;')
    station.step(1)
    expect(station.fault()?.message).toContain('FOR')
  })

  it('reports division by zero', () => {
    const { station } = load('Count := 0;\nTotal := 4 / Count;')
    station.step(1)
    expect(station.fault()?.message).toContain('zero')
  })

  it('holds the Station still once faulted, until it is reset', () => {
    const { station } = load('Total := 4 / 0;')
    station.step(1)
    expect(station.fault()).not.toBeNull()
    station.step(5)
    expect(station.scanCount()).toBe(0)
    station.reset()
    expect(station.fault()).toBeNull()
  })
})

describe('Typed Structured Text: diagnostics point at the mistake', () => {
  it('points at the offending expression, not the whole line', () => {
    const source = 'Count := 1;\nSpeed := 2.5;\nCount := Speed;'
    const [diagnostic] = diagnosticsOf(source)
    // The mistake is the value being assigned, not the Tag receiving it.
    expect(diagnostic).toMatchObject({ line: 3, column: 10, length: 5 })
  })

  it('counts every statement, however deeply nested', () => {
    const { result } = load('IF Start THEN\n  Count := 1;\n  Total := 2;\nEND_IF;\nFlag := TRUE;')
    // The IF counts as a statement, and so do both assignments inside it.
    expect(result.ok && result.program.statementCount).toBe(4)
  })
})

describe('Typed Structured Text: enumerated values', () => {
  /** The same cell, plus one enumerated INT Tag the way SEMI E10 needs it. */
  const enumTags: readonly TagDecl[] = [
    ...tags,
    {
      name: 'E10State',
      type: 'INT',
      direction: 'output',
      enum: ['NonScheduled', 'UnscheduledDowntime', 'ScheduledDowntime', 'Engineering', 'Standby', 'Productive'],
    },
    { name: 'Mode', type: 'INT', direction: 'input', enum: ['Production', 'Maintenance'] },
  ]
  const enumCell: CellConfig = { name: 'enums', tags: enumTags, mechanisms: [], scanPeriodMs: 10, substepMs: 1 }
  const run = (source: string) => {
    const station = createStation(enumCell)
    const result = station.load(source)
    if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n'))
    station.step(1)
    return station
  }
  const rejected = (source: string) => {
    const station = createStation(enumCell)
    const result = station.load(source)
    if (result.ok) throw new Error('expected diagnostics, but the program loaded')
    return result.diagnostics
  }

  it('numbers the members in declaration order, from 0', () => {
    expect(run('E10State := NonScheduled;').read('E10State')).toBe(0)
    expect(run('E10State := Standby;').read('E10State')).toBe(4)
    expect(run('E10State := Productive;').read('E10State')).toBe(5)
  })

  it('compares a member against the Tag, both ways round', () => {
    const station = run('E10State := Engineering; Flag := E10State = Engineering;\nE10State := Standby;\nFlag := Flag OR Standby = E10State;')
    expect(station.read('Flag')).toBe(true)
  })

  it('accepts members as CASE labels', () => {
    const station = run(`E10State := Standby;
CASE E10State OF
  NonScheduled:
    Count := 1;
  Standby:
    Count := 4;
  Productive:
    Count := 5;
END_CASE;`)
    expect(station.read('Count')).toBe(4)
  })

  it('mixes members and numbers in one CASE label list', () => {
    const station = run(`E10State := 4;
CASE E10State OF
  NonScheduled, 3, Standby:
    Count := 9;
ELSE
  Count := 0;
END_CASE;`)
    expect(station.read('Count')).toBe(9)
  })

  it('resolves members case-insensitively, like Tag names', () => {
    expect(run('E10State := standby;').read('E10State')).toBe(4)
    expect(run('E10State := STANDBY;').read('E10State')).toBe(4)
  })

  it('refuses a name that is neither a Tag nor a member, and says which it looked for', () => {
    const [diagnostic] = rejected('E10State := Standb;')
    expect(diagnostic?.message).toContain('Standb')
    expect(diagnostic?.message).toContain('E10State')
    // The hint has to name a member that does exist: that is the whole point of
    // writing an enumeration down.
    expect(diagnostic?.message).toContain('Standby')
  })

  it('refuses one member name that means two different numbers, and names both', () => {
    const clash: CellConfig = {
      name: 'clash',
      tags: [
        { name: 'A', type: 'INT', direction: 'output', enum: ['Idle', 'Busy'] },
        { name: 'B', type: 'INT', direction: 'output', enum: ['Busy', 'Done'] },
      ],
      mechanisms: [],
      scanPeriodMs: 10,
      substepMs: 1,
    }
    const result = createStation(clash).load('A := Idle;')
    if (result.ok) throw new Error('expected the duplicate member to be refused')
    const message = result.diagnostics.map((d) => d.message).join(' ')
    // 'Busy' is 1 in A and 0 in B: a name that means one thing here and another
    // there, so the checker refuses it rather than guessing.
    expect(message).toContain('Busy')
    expect(message).toContain('A')
    expect(message).toContain('B')
  })

  it('lets two Tags declare the same places, because a shared set is one set', () => {
    const places: CellConfig = {
      name: 'places',
      tags: [
        { name: 'Cmd', type: 'INT', direction: 'output', enum: ['Home', 'Port'] },
        { name: 'At', type: 'INT', direction: 'input', enum: ['Home', 'Port'] },
      ],
      mechanisms: [],
      scanPeriodMs: 10,
      substepMs: 1,
    }
    const station = createStation(places)
    const loaded = station.load('Cmd := Port;')
    if (!loaded.ok) throw new Error(loaded.diagnostics.map((d) => d.message).join(' '))
    station.step(1)
    expect(station.read('Cmd')).toBe(1)
  })

  it('refuses a Tag that has the same name as an enum member', () => {
    // Otherwise 'Standby' means two things and the checker has to pick one.
    const clash: CellConfig = {
      name: 'clash2',
      tags: [
        { name: 'E10State', type: 'INT', direction: 'output', enum: ['Standby', 'Productive'] },
        { name: 'Standby', type: 'BOOL', direction: 'input' },
      ],
      mechanisms: [],
      scanPeriodMs: 10,
      substepMs: 1,
    }
    const result = createStation(clash).load('E10State := Productive;')
    if (result.ok) throw new Error('expected the name clash to be refused')
    const message = result.diagnostics.map((d) => d.message).join(' ')
    expect(message).toContain('Standby')
    expect(message).toContain('E10State')
  })

  it('still rejects a BOOL where an INT member belongs', () => {
    const [diagnostic] = rejected('Flag := Standby;')
    expect(diagnostic?.message).toContain('BOOL')
  })
})
