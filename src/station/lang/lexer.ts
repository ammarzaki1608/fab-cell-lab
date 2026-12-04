import type { Diagnostic } from '../types'

export type TokenKind =
  | 'ident'
  | 'keyword'
  | 'boolLiteral'
  | 'assign'
  | 'lparen'
  | 'rparen'
  | 'semi'
  | 'eof'

export interface Token {
  readonly kind: TokenKind
  readonly text: string
  readonly line: number
  readonly column: number
  readonly length: number
}

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'XOR'])

export class LexError extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.message)
  }
}

export function lex(source: string): Token[] {
  const tokens: Token[] = []
  let line = 1
  let column = 1
  let i = 0

  const push = (kind: TokenKind, text: string, startLine: number, startColumn: number) => {
    tokens.push({ kind, text, line: startLine, column: startColumn, length: text.length })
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
    if (ch === ':' && source[i + 1] === '=') {
      push('assign', ':=', line, column)
      i += 2
      column += 2
      continue
    }
    if (ch === '(' || ch === ')') {
      push(ch === '(' ? 'lparen' : 'rparen', ch, line, column)
      i += 1
      column += 1
      continue
    }
    if (ch === ';') {
      push('semi', ';', line, column)
      i += 1
      column += 1
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const startLine = line
      const startColumn = column
      let text = ''
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i]!)) {
        text += source[i]
        i += 1
        column += 1
      }
      const upper = text.toUpperCase()
      if (upper === 'TRUE' || upper === 'FALSE') push('boolLiteral', upper, startLine, startColumn)
      else if (KEYWORDS.has(upper)) push('keyword', upper, startLine, startColumn)
      else push('ident', text, startLine, startColumn)
      continue
    }
    throw new LexError({ line, column, length: 1, message: `Unexpected character '${ch}'` })
  }
  push('eof', '', line, column)
  return tokens
}
