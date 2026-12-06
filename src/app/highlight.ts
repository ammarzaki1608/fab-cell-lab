import type { Diagnostic } from '../station'

export type SpanClass = 'kw' | 'type' | 'num' | 'time' | 'bool' | 'ident' | 'op' | 'comment' | 'plain'

/**
 * Colours come from the same syntax the parser accepts, not a second regex
 * guess: keywords and type names are the parser's own lists.
 */
const KEYWORDS = new Set([
  'AND', 'OR', 'NOT', 'XOR', 'MOD', 'IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF',
  'CASE', 'OF', 'END_CASE', 'FOR', 'TO', 'BY', 'DO', 'END_FOR', 'WHILE', 'END_WHILE',
])
const TYPES = new Set(['BOOL', 'INT', 'DINT', 'REAL', 'TIME'])

export function classify(source: string): SpanClass[] {
  const classes: SpanClass[] = new Array<SpanClass>(source.length).fill('plain')
  let i = 0
  const paint = (from: number, to: number, cls: SpanClass) => {
    for (let j = from; j < to && j < classes.length; j += 1) classes[j] = cls
  }

  while (i < source.length) {
    const ch = source[i]!
    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i)
      paint(i, end === -1 ? source.length : end, 'comment')
      i = end === -1 ? source.length : end
      continue
    }
    if (ch === '(' && source[i + 1] === '*') {
      const end = source.indexOf('*)', i + 2)
      paint(i, end === -1 ? source.length : end + 2, 'comment')
      i = end === -1 ? source.length : end + 2
      continue
    }
    if ((ch === 'T' || ch === 't') && source[i + 1] === '#') {
      let j = i + 2
      while (j < source.length && /[0-9A-Za-z.]/.test(source[j]!)) j += 1
      paint(i, j, 'time')
      i = j
      continue
    }
    if (/[0-9]/.test(ch)) {
      let j = i
      while (j < source.length && /[0-9.eE]/.test(source[j]!) && !(source[j] === 'e' && !/[0-9+-]/.test(source[j + 1] ?? ''))) j += 1
      paint(i, j, 'num')
      i = j
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j]!)) j += 1
      const word = source.slice(i, j)
      const upper = word.toUpperCase()
      paint(i, j, KEYWORDS.has(upper) ? 'kw' : TYPES.has(upper) ? 'type' : upper === 'TRUE' || upper === 'FALSE' ? 'bool' : 'ident')
      i = j
      continue
    }
    if (':=<>+-*/[](),;:'.includes(ch)) {
      const two = source.slice(i, i + 2)
      const width = [':=', '<=', '>=', '<>'].includes(two) ? 2 : 1
      paint(i, i + width, 'op')
      i += width
      continue
    }
    i += 1
  }
  return classes
}

export function offsetOf(source: string, line: number, column: number): number {
  let currentLine = 1
  let offset = 0
  while (currentLine < line && offset < source.length) {
    if (source[offset] === '\n') currentLine += 1
    offset += 1
  }
  return offset + column - 1
}


export interface Segment {
  readonly text: string
  readonly cls: string
}

/**
 * Paints the source into spans, and marks the exact characters a Diagnostic
 * points at. Pure, so the underlines can be tested without a browser.
 */
export function segments(source: string, diagnostics: readonly Diagnostic[]): Segment[] {
  const classes = classify(source)
  const flagged = new Set<number>()
  for (const diagnostic of diagnostics) {
    const start = offsetOf(source, diagnostic.line, diagnostic.column)
    for (let j = start; j < start + Math.max(diagnostic.length, 1); j += 1) flagged.add(j)
  }

  const out: Segment[] = []
  for (let i = 0; i < source.length; i += 1) {
    const cls = `${classes[i]}${flagged.has(i) ? ' diag' : ''}`
    const last = out[out.length - 1]
    if (last && last.cls === cls) out[out.length - 1] = { text: last.text + source[i], cls }
    else out.push({ text: source[i]!, cls })
  }
  return out
}
