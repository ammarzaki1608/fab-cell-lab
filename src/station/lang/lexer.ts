import type { Diagnostic } from '../types'

export type TokenKind =
  | 'ident'
  | 'keyword'
  | 'typeName'
  | 'fbType'
  | 'boolLiteral'
  | 'intLiteral'
  | 'realLiteral'
  | 'timeLiteral'
  | 'op'
  | 'assign'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'comma'
  | 'dot'
  | 'colon'
  | 'semi'
  | 'eof'

export interface Token {
  readonly kind: TokenKind
  /** For 'op' the operator text; for literals the source text (TIME keeps its unit). */
  readonly text: string
  readonly line: number
  readonly column: number
  readonly length: number
}

export class LexError extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.message)
  }
}

const KEYWORDS = new Set([
  'AND',
  'OR',
  'NOT',
  'XOR',
  'MOD',
  'IF',
  'THEN',
  'ELSIF',
  'ELSE',
  'END_IF',
  'CASE',
  'OF',
  'END_CASE',
  'FOR',
  'TO',
  'BY',
  'DO',
  'END_FOR',
  'WHILE',
  'END_WHILE',
  'VAR',
  'END_VAR',
])

const TYPE_NAMES = new Set(['BOOL', 'INT', 'DINT', 'REAL', 'TIME'])

export const FB_TYPE_NAMES = new Set([
  'TON',
  'TOF',
  'TP',
  'R_TRIG',
  'F_TRIG',
  'CTU',
  'CTD',
  'SR',
  'RS',
  'PID',
])

const TWO_CHAR_OPS = new Set(['<=', '>=', '<>'])

export function lex(source: string): Token[] {
  const tokens: Token[] = []
  let line = 1
  let column = 1
  let i = 0

  const push = (kind: TokenKind, text: string, startLine: number, startColumn: number) =>
    tokens.push({ kind, text, line: startLine, column: startColumn, length: text.length })

  const fail = (message: string): never => {
    throw new LexError({ line, column, length: 1, message })
  }

  while (i < source.length) {
    const ch = source[i]!

    if (ch === '\n') {
      i += 1
      line += 1
      column = 1
      continue
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1
      column += 1
      continue
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') {
        i += 1
        column += 1
      }
      continue
    }
    if (ch === '(' && source[i + 1] === '*') {
      i += 2
      column += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === ')')) {
        if (source[i] === '\n') {
          line += 1
          column = 1
        } else {
          column += 1
        }
        i += 1
      }
      if (i >= source.length) fail("Unclosed comment: expected '*)'")
      i += 2
      column += 2
      continue
    }

    // TIME literal: T#1s500ms, T#1m30s, T#250ms
    if ((ch === 'T' || ch === 't') && source[i + 1] === '#') {
      const startLine = line
      const startColumn = column
      let j = i + 2
      while (j < source.length && /[0-9A-Za-z.]/.test(source[j]!)) j += 1
      const text = source.slice(i, j)
      if (text.length <= 2) fail("A TIME literal needs a value, for example T#500ms")
      push('timeLiteral', text, startLine, startColumn)
      column += j - i
      i = j
      continue
    }

    if (ch === ':' && source[i + 1] === '=') {
      push('assign', ':=', line, column)
      i += 2
      column += 2
      continue
    }
    if (TWO_CHAR_OPS.has(source.slice(i, i + 2))) {
      push('op', source.slice(i, i + 2), line, column)
      i += 2
      column += 2
      continue
    }

    const single: Record<string, TokenKind> = {
      '(': 'lparen',
      ')': 'rparen',
      '[': 'lbracket',
      ']': 'rbracket',
      ',': 'comma',
      '.': 'dot',
      ':': 'colon',
      ';': 'semi',
    }
    const kind = single[ch]
    if (kind) {
      push(kind, ch, line, column)
      i += 1
      column += 1
      continue
    }
    if ('+-*/=<>'.includes(ch)) {
      push('op', ch, line, column)
      i += 1
      column += 1
      continue
    }

    if (/[0-9]/.test(ch)) {
      const startLine = line
      const startColumn = column
      let j = i
      while (j < source.length && /[0-9]/.test(source[j]!)) j += 1
      let real = false
      if (source[j] === '.' && /[0-9]/.test(source[j + 1] ?? '')) {
        real = true
        j += 1
        while (j < source.length && /[0-9]/.test(source[j]!)) j += 1
      }
      if (source[j] === 'e' || source[j] === 'E') {
        let k = j + 1
        if (source[k] === '+' || source[k] === '-') k += 1
        if (/[0-9]/.test(source[k] ?? '')) {
          real = true
          j = k
          while (j < source.length && /[0-9]/.test(source[j]!)) j += 1
        }
      }
      const text = source.slice(i, j)
      push(real ? 'realLiteral' : 'intLiteral', text, startLine, startColumn)
      column += j - i
      i = j
      continue
    }

    if (/[A-Za-z_]/.test(ch)) {
      const startLine = line
      const startColumn = column
      let j = i
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j]!)) j += 1
      const text = source.slice(i, j)
      const upper = text.toUpperCase()
      const kindOf: TokenKind =
        upper === 'TRUE' || upper === 'FALSE'
          ? 'boolLiteral'
          : KEYWORDS.has(upper)
            ? 'keyword'
            : TYPE_NAMES.has(upper)
              ? 'typeName'
              : FB_TYPE_NAMES.has(upper)
                ? 'fbType'
                : 'ident'
      push(kindOf, upper === 'TRUE' || upper === 'FALSE' ? upper : text, startLine, startColumn)
      column += j - i
      i = j
      continue
    }

    fail(`Unexpected character '${ch}'`)
  }

  push('eof', '', line, column)
  return tokens
}

/** Milliseconds for a T# literal, or null when the shape is not IEC. */
export function parseTimeLiteral(text: string): number | null {
  const body = text.slice(text.indexOf('#') + 1)
  const units: Record<string, number> = {
    d: 86_400_000,
    h: 3_600_000,
    m: 60_000,
    s: 1_000,
    ms: 1,
  }
  let total = 0
  let index = 0
  let matched = false
  while (index < body.length) {
    const number = /^[0-9]+(\.[0-9]+)?/.exec(body.slice(index))
    if (!number) return null
    index += number[0].length
    const unit = /^(ms|d|h|m|s)/.exec(body.slice(index))
    if (!unit) return null
    index += unit[0].length
    const scale = units[unit[0]]
    if (scale === undefined) return null
    total += Number(number[0]) * scale
    matched = true
  }
  return matched ? total : null
}
