import type { AssignStatement, Expr, ProgramAst, Statement } from './ast'
import type { Diagnostic } from '../types'
import { lex, LexError, type Token } from './lexer'

export class ParseError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'Parse error')
  }
}

export function parse(source: string): ProgramAst {
  let tokens: Token[]
  try {
    tokens = lex(source)
  } catch (error) {
    if (error instanceof LexError) throw new ParseError([error.diagnostic])
    throw error
  }

  let index = 0
  const peek = (): Token => tokens[index]!
  const next = (): Token => tokens[index++]!

  const fail = (token: Token, message: string): never => {
    throw new ParseError([{ line: token.line, column: token.column, length: Math.max(token.length, 1), message }])
  }

  const expect = (kind: Token['kind'], message: string): Token => {
    const token = peek()
    if (token.kind !== kind) fail(token, message)
    return next()
  }

  const parsePrimary = (): Expr => {
    const token = peek()
    if (token.kind === 'boolLiteral') {
      next()
      return { kind: 'bool', value: token.text === 'TRUE', pos: token }
    }
    if (token.kind === 'ident') {
      next()
      return { kind: 'ref', name: token.text, pos: token }
    }
    if (token.kind === 'lparen') {
      next()
      const inner = parseOr()
      expect('rparen', "Expected ')' to close the bracket")
      return inner
    }
    if (token.kind === 'keyword' && token.text === 'NOT') {
      next()
      return { kind: 'not', operand: parsePrimary(), pos: token }
    }
    return fail(token, `Expected a Tag name, TRUE, FALSE or '(' but found ${describe(token)}`)
  }

  const parseAnd = (): Expr => {
    let left = parsePrimary()
    while (peek().kind === 'keyword' && peek().text === 'AND') {
      const op = next()
      left = { kind: 'binary', op: 'AND', left, right: parsePrimary(), pos: op }
    }
    return left
  }

  const parseXor = (): Expr => {
    let left = parseAnd()
    while (peek().kind === 'keyword' && peek().text === 'XOR') {
      const op = next()
      left = { kind: 'binary', op: 'XOR', left, right: parseAnd(), pos: op }
    }
    return left
  }

  const parseOr = (): Expr => {
    let left = parseXor()
    while (peek().kind === 'keyword' && peek().text === 'OR') {
      const op = next()
      left = { kind: 'binary', op: 'OR', left, right: parseXor(), pos: op }
    }
    return left
  }

  const parseStatement = (): Statement => {
    const target = expect('ident', 'Expected a Tag name at the start of the statement')
    const assign = expect('assign', `Expected ':=' after ${target.text}`)
    const expr = parseOr()
    const semi = expect('semi', "Expected ';' at the end of the statement")
    const statement: AssignStatement = {
      kind: 'assign',
      target: target.text,
      targetPos: target,
      expr,
      line: assign.line,
    }
    void semi
    return statement
  }

  const statements: Statement[] = []
  while (peek().kind !== 'eof') {
    if (peek().kind === 'semi') {
      next()
      continue
    }
    statements.push(parseStatement())
  }
  return { statements }
}

function describe(token: Token): string {
  if (token.kind === 'eof') return 'the end of the program'
  return `'${token.text}'`
}
