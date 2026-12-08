import { describe, expect, it } from 'vitest'
import { createStation } from './index'
import { efemCell } from './cells/efem'

describe('Station: loading a Structured Text program', () => {
  it('accepts a BOOL assignment built from input and memory tags', () => {
    const station = createStation(efemCell)

    const result = station.load('DoorOpenCmd := OpenBtn AND NOT TransferActive;')

    expect(result.ok).toBe(true)
  })
})

describe('Station: Diagnostics', () => {
  it('reports an unknown Tag at the exact column it appears in', () => {
    const station = createStation(efemCell)

    const result = station.load('DoorOpenCmd := OpenBtn AND NotATag;')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.diagnostics[0]).toMatchObject({ line: 1, column: 28, length: 7 })
    expect(result.diagnostics[0]?.message).toContain("Unknown Tag 'NotATag'")
  })

  it('refuses to let a Program write an input Tag', () => {
    const station = createStation(efemCell)

    const result = station.load('OpenBtn := TRUE;')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.diagnostics[0]?.message).toContain('input written by the Cell')
  })

  it('points at the missing semicolon', () => {
    const station = createStation(efemCell)

    const result = station.load('DoorOpenCmd := TRUE')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.diagnostics[0]?.message).toContain("Expected ';'")
  })
})

describe('Station: running a Scan', () => {
  it('reads inputs, executes the Program and publishes outputs', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := OpenBtn AND NOT TransferActive;').ok).toBe(true)

    station.setInput('OpenBtn', true)
    station.setInput('TransferActive', false)
    station.step(1)
    expect(station.read('DoorOpenCmd')).toBe(true)

    station.setInput('TransferActive', true)
    station.step(1)
    expect(station.read('DoorOpenCmd')).toBe(false)
  })

  it('steps exactly the number of Scans asked for and advances Sim Time with them', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := TRUE;').ok).toBe(true)

    station.step(3)

    expect(station.scanCount()).toBe(3)
    expect(station.simTimeMs()).toBe(30)
  })

  it('records which statement last wrote each Tag', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := OpenBtn;\nDoorOpenCmd := TransferActive;').ok).toBe(true)

    station.setInput('OpenBtn', true)
    station.step(1)

    const snapshot = station.snapshot()
    expect(snapshot.lastWriter['DoorOpenCmd']).toBe('line 2')
  })
})

describe('Station: the load port door follows Sim Time', () => {
  it('moves part way and then arrives, and the sensors agree', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := OpenBtn;').ok).toBe(true)
    station.setInput('OpenBtn', true)

    station.step(1)
    // The output is published at the end of the Scan, so the door has only just started to move.
    expect(station.read('DoorPosition')).toBeLessThan(0.01)

    station.advanceByMs(400)
    const partWay = station.read('DoorPosition') as number
    expect(partWay).toBeGreaterThan(0)
    expect(partWay).toBeLessThan(1)
    expect(station.read('DoorOpenSensor')).toBe(false)
    expect(station.read('DoorClosedSensor')).toBe(false)

    station.advanceByMs(2000)
    expect(station.read('DoorPosition')).toBeCloseTo(1, 2)
    expect(station.read('DoorOpenSensor')).toBe(true)
    expect(station.read('DoorClosedSensor')).toBe(false)
  })

  it('moves at the same Sim Time rate no matter how it is stepped', () => {
    const one = createStation(efemCell)
    const other = createStation(efemCell)
    expect(one.load('DoorOpenCmd := TRUE;').ok).toBe(true)
    expect(other.load('DoorOpenCmd := TRUE;').ok).toBe(true)

    one.advanceByMs(250)
    for (let i = 0; i < 5; i += 1) other.advanceByMs(50)

    expect(one.read('DoorPosition')).toBeCloseTo(other.read('DoorPosition') as number, 6)
  })
})

describe('Station: forcing an input', () => {
  it('holds a forced input against the Mechanism until it is released', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := OpenBtn;').ok).toBe(true)
    station.advanceByMs(100)
    expect(station.read('DoorClosedSensor')).toBe(true)

    station.force('DoorClosedSensor', false)
    station.advanceByMs(200)
    expect(station.read('DoorClosedSensor')).toBe(false)
    expect(station.forcedTags()).toContain('DoorClosedSensor')

    station.release('DoorClosedSensor')
    station.advanceByMs(50)
    expect(station.read('DoorClosedSensor')).toBe(true)
    expect(station.forcedTags()).not.toContain('DoorClosedSensor')
  })

  it('returns a released input to its field value, even if nothing drives it', () => {
    // ES is written by no Mechanism, so before this rule an emergency stop that
    // the operator forced and then released stayed latched TRUE for ever.
    const station = createStation(efemCell)
    expect(station.read('ES')).toBe(false)

    station.force('ES', true)
    station.advanceByMs(50)
    expect(station.read('ES')).toBe(true)

    station.release('ES')
    expect(station.read('ES')).toBe(false)
  })

  it('remembers the field value across repeated forcing', () => {
    const station = createStation(efemCell)
    station.force('ES', true)
    station.force('ES', false)
    station.release('ES')
    // Released back to the field, not to the last forced value.
    expect(station.read('ES')).toBe(false)
  })

  it('refuses to force an output Tag, which the Program owns', () => {
    const station = createStation(efemCell)
    expect(() => station.force('DoorOpenCmd', true)).toThrow(/output written by the Program/)
  })
})

describe('Station: Scan Snapshot history', () => {
  it('keeps a bounded history of the most recent 1000 Scans', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := TRUE;').ok).toBe(true)

    station.step(1500)

    const history = station.history()
    expect(history).toHaveLength(1000)
    expect(history[0]?.scan).toBe(501)
    expect(history[history.length - 1]?.scan).toBe(1500)
  })

  it('gives the values and the last writer at any Scan it still holds', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := OpenBtn;\nDoorOpenCmd := TransferActive;').ok).toBe(true)
    station.setInput('OpenBtn', true)
    station.step(5)

    const snapshot = station.inspect(3)

    expect(snapshot).not.toBeNull()
    if (!snapshot) return
    expect(snapshot.scan).toBe(3)
    // The second assignment wins, so the last writer is line 2 and the value is TransferActive's.
    expect(snapshot.values.DoorOpenCmd).toBe(false)
    expect(snapshot.lastWriter.DoorOpenCmd).toBe('line 2')
  })

  it('reports a Scan it no longer holds instead of inventing one', () => {
    const station = createStation(efemCell)
    expect(station.load('DoorOpenCmd := TRUE;').ok).toBe(true)
    station.step(5)

    expect(station.inspect(4)).not.toBeNull()
    expect(station.inspect(99)).toBeNull()
  })
})

describe('Station: determinism', () => {
  const program = 'DoorOpenCmd := OpenBtn AND NOT TransferActive;'

  it('produces identical histories for two identical runs', () => {
    const run = () => {
      const station = createStation(efemCell)
      station.load(program)
      station.setInput('OpenBtn', true)
      station.advanceByMs(250)
      station.setInput('TransferActive', true)
      station.advanceByMs(250)
      return station.history()
    }

    expect(run()).toEqual(run())
  })

  it('does not depend on how Sim Time is chunked', () => {
    const one = createStation(efemCell)
    const many = createStation(efemCell)
    one.load(program)
    many.load(program)
    one.setInput('OpenBtn', true)
    many.setInput('OpenBtn', true)

    one.advanceByMs(300)
    for (let i = 0; i < 30; i += 1) many.advanceByMs(10)

    expect(one.history()).toEqual(many.history())
  })
})
