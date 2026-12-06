import { describe, expect, it } from 'vitest'
import { classify, offsetOf, segments } from './highlight'

const classAt = (source: string, index: number) => classify(source)[index]

describe('Editor highlighting', () => {
  it('knows keywords, type names, booleans and TIME literals', () => {
    const source = 'IF Start THEN Flag := TRUE; Elapsed := T#1s; END_IF;'
    expect(classAt(source, 0)).toBe('kw')
    expect(classAt(source, source.indexOf('Start'))).toBe('ident')
    expect(classAt(source, source.indexOf('TRUE'))).toBe('bool')
    expect(classAt(source, source.indexOf('T#1s'))).toBe('time')
  })

  it('colours a conversion call as a type name', () => {
    const source = 'Count := INT(3.9);'
    expect(classAt(source, source.indexOf('INT'))).toBe('type')
  })

  it('treats both comment forms as comments', () => {
    const line = 'x := 1; // note'
    expect(classAt(line, line.indexOf('//'))).toBe('comment')
    const block = '(* note *) x := 1;'
    expect(classAt(block, 0)).toBe('comment')
    expect(classAt(block, block.indexOf('x :='))).toBe('ident')
  })
})

describe('Diagnostic underlines', () => {
  it('maps a line and column to an offset', () => {
    const source = 'Count := 1;\nSpeed := 2.5;'
    expect(offsetOf(source, 1, 1)).toBe(0)
    // 'Count := 1;' is 11 characters, so line 2 begins at offset 12.
    expect(offsetOf(source, 2, 1)).toBe(12)
    expect(offsetOf(source, 2, 10)).toBe(21)
  })

  it('marks exactly the characters the diagnostic points at', () => {
    const source = 'Count := 1;\nSpeed := 2.5;'
    // '2.5' on line 2 is at column 10 and three characters wide.
    const painted = segments(source, [{ line: 2, column: 10, length: 3, message: 'nope' }])
    const underlined = painted
      .filter((segment) => segment.cls.includes('diag'))
      .map((segment) => segment.text)
      .join('')

    expect(underlined).toBe('2.5')
  })

  it('joins neighbouring characters that share a style', () => {
    const painted = segments('Flag := TRUE;', [])
    expect(painted.map((segment) => segment.text).join('')).toBe('Flag := TRUE;')
    expect(painted.every((segment) => segment.text.length > 0)).toBe(true)
  })
})
