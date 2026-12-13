import type { BinaryOp, CaseLabel, Expr, InstanceDecl, ProgramAst, Statement, TargetRef, UnaryOp } from './ast'
import type { Diagnostic, FbType, TagType } from '../types'
import { FB_TYPE_NAMES, lex, LexError, parseTimeLiteral, type Token } from './lexer'

export class ParseError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'Parse error')
  }
}

const COMPARISONS = new Set<string>(['=', '<>', '<', '>', '<=', '>='])

class Parser {
  private index = 0

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)]!
  }

  private next(): Token {
    return this.tokens[this.index++]!
  }

  private atKeyword(...names: string[]): boolean {
    const token = this.peek()
    return token.kind === 'keyword' && names.includes(token.text.toUpperCase())
  }

  private atOp(...ops: string[]): boolean {
    const token = this.peek()
    return token.kind === 'op' && ops.includes(token.text)
  }

  private fail(token: Token, message: string): never {
    throw new ParseError([{ line: token.line, column: token.column, length: Math.max(token.length, 1), message }])
  }

  private expectKeyword(name: string, hint: string): Token {
    if (!this.atKeyword(name)) this.fail(this.peek(), hint)
    return this.next()
  }

  private expectKind(kind: Token['kind'], hint: string): Token {
    const token = this.peek()
    if (token.kind !== kind) this.fail(token, hint)
    return this.next()
  }

  parseProgram(): ProgramAst {
    const instances: InstanceDecl[] = []
    while (this.atKeyword('VAR')) {
      const keyword = this.next()
      for (;;) {
        if (this.atKeyword('END_VAR')) break
        if (this.peek().kind === 'eof') {
          this.fail(this.peek(), "Expected 'END_VAR' to close the VAR block")
        }
        const name = this.expectKind('ident', 'Expected an instance name inside VAR')
        this.expectKind('colon', `Expected ':' after '${name.text}'`)
        const type = this.peek()
        if (type.kind !== 'fbType') {
          this.fail(
            type,
            `${describe(type)} is not a function block type this engine knows. Use one of ${[...FB_TYPE_NAMES].join(', ')}.`,
          )
        }
        this.next()
        this.expectKind('semi', `Expected ';' after the declaration of '${name.text}'`)
        instances.push({ name: name.text, fbType: type.text.toUpperCase() as FbType, pos: name })
      }
      this.next()
      void keyword
    }

    const statements: Statement[] = []
    while (this.peek().kind !== 'eof') {
      if (this.peek().kind === 'semi') {
        this.next()
        continue
      }
      statements.push(this.parseStatement())
    }
    return { instances, statements }
  }

  private parseStatement(): Statement {
    const token = this.peek()
    if (token.kind === 'ident' && this.peek(1).kind === 'lparen') return this.parseCall()
    if (token.kind === 'keyword') {
      const keyword = token.text.toUpperCase()
      if (keyword === 'IF') return this.parseIf()
      if (keyword === 'CASE') return this.parseCase()
      if (keyword === 'FOR') return this.parseFor()
      if (keyword === 'WHILE') return this.parseWhile()
    }
    return this.parseAssign()
  }

  private parseCall(): Statement {
    const name = this.next()
    this.expectKind('lparen', `Expected '(' after '${name.text}'`)

    const args: { name: string; expr: Expr; pos: { line: number; column: number; length: number } }[] = []
    while (this.peek().kind !== 'rparen') {
      const argName = this.expectKind('ident', 'Expected a parameter name such as IN or PT')
      this.expectKind('assign', `Expected ':=' after the parameter '${argName.text}'`)
      args.push({ name: argName.text, expr: this.parseExpr(), pos: argName })
      if (this.peek().kind === 'comma') {
        this.next()
        continue
      }
      break
    }
    this.expectKind('rparen', `Expected ')' to close the call to '${name.text}'`)
    this.expectKind('semi', `Expected ';' after the call to '${name.text}'`)
    return { kind: 'call', name: name.text, args, pos: name, line: name.line }
  }

  private parseAssign(): Statement {
    const target = this.parseTarget()
    this.expectKind('assign', `Expected ':=' after '${target.name}'`)
    const expr = this.parseExpr()
    this.expectKind('semi', "Expected ';' at the end of the statement")
    return { kind: 'assign', target, expr, line: target.pos.line }
  }

  private parseTarget(): TargetRef {
    const name = this.expectKind('ident', 'Expected a Tag name here')
    if (this.peek().kind !== 'lbracket') return { name: name.text, pos: name }
    this.next()
    const index = this.parseExpr()
    this.expectKind('rbracket', "Expected ']' to close the array index")
    return { name: name.text, index, pos: name }
  }

  private parseIf(): Statement {
    const keyword = this.next()
    const branches: { cond: Expr; body: Statement[] }[] = []

    const branch = (): void => {
      const cond = this.parseExpr()
      this.expectKeyword('THEN', "Expected 'THEN' after the IF condition")
      branches.push({ cond, body: this.parseStatementsUntil('ELSIF', 'ELSE', 'END_IF') })
    }

    branch()
    while (this.atKeyword('ELSIF')) {
      this.next()
      branch()
    }

    let otherwise: Statement[] | undefined
    if (this.atKeyword('ELSE')) {
      this.next()
      otherwise = this.parseStatementsUntil('END_IF')
    }
    this.expectKeyword('END_IF', "Expected 'END_IF;' to close the IF")
    this.expectKind('semi', "Expected ';' after END_IF")
    return { kind: 'if', branches, otherwise, line: keyword.line }
  }

  /**
   * A CASE label is a whole number or an enumerated name, followed by ':' or
   * ','. The body of the previous branch ends where the next label starts.
   */
  private atCaseLabel(): boolean {
    const kind = this.peek().kind
    if (kind !== 'intLiteral' && kind !== 'ident') return false
    const next = this.peek(1)
    return next.kind === 'colon' || next.kind === 'comma'
  }

  private parseStatementsUntil(...terminators: string[]): Statement[] {
    const body: Statement[] = []
    for (;;) {
      const token = this.peek()
      if (token.kind === 'eof') {
        this.fail(token, `Expected ${terminators.map((name) => `'${name}'`).join(' or ')} before the end of the program`)
      }
      if (token.kind === 'keyword' && terminators.includes(token.text.toUpperCase())) return body
      if (terminators.includes('END_CASE') && this.atCaseLabel()) return body
      if (token.kind === 'semi') {
        this.next()
        continue
      }
      body.push(this.parseStatement())
    }
  }

  private parseCase(): Statement {
    const keyword = this.next()
    const selector = this.parseExpr()
    this.expectKeyword('OF', "Expected 'OF' after the CASE selector")

    const cases: { labels: CaseLabel[]; body: Statement[] }[] = []
    let otherwise: Statement[] | undefined

    for (;;) {
      if (this.atKeyword('ELSE')) {
        this.next()
        otherwise = this.parseStatementsUntil('END_CASE')
        break
      }
      if (this.atKeyword('END_CASE')) break
      if (this.peek().kind === 'eof') {
        this.fail(this.peek(), "Expected 'END_CASE;' to close the CASE")
      }
      if (this.peek().kind === 'semi') {
        this.next()
        continue
      }

      const labels: CaseLabel[] = []
      for (;;) {
        const label = this.peek()
        if (label.kind === 'intLiteral') {
          this.next()
          labels.push({ kind: 'number', value: Number(label.text) })
        } else if (label.kind === 'ident') {
          // A name, resolved against the Tag Table's enumerations when checked:
          // 'CASE E10State OF Standby:' is the whole point of an enumerated Tag.
          this.next()
          labels.push({ kind: 'name', name: label.text, pos: label })
        } else {
          this.fail(label, 'Expected a whole number or an enumerated name as a CASE label')
        }
        if (this.peek().kind === 'comma') {
          this.next()
          continue
        }
        break
      }
      this.expectKind('colon', "Expected ':' after the CASE label")
      cases.push({ labels, body: this.parseStatementsUntil('END_CASE', 'ELSE') })
    }

    this.expectKeyword('END_CASE', "Expected 'END_CASE;' to close the CASE")
    this.expectKind('semi', "Expected ';' after END_CASE")
    return { kind: 'case', selector, cases, otherwise, line: keyword.line }
  }

  private parseFor(): Statement {
    const keyword = this.next()
    const variable: TargetRef = { name: this.expectKind('ident', 'Expected a loop variable after FOR').text, pos: this.peek(-1) }
    this.expectKind('assign', "Expected ':=' after the FOR loop variable")
    const from = this.parseExpr()
    this.expectKeyword('TO', "Expected 'TO' in the FOR statement")
    const to = this.parseExpr()
    const by = this.atKeyword('BY') ? (this.next(), this.parseExpr()) : undefined
    this.expectKeyword('DO', "Expected 'DO' in the FOR statement")
    const body = this.parseStatementsUntil('END_FOR')
    this.expectKeyword('END_FOR', "Expected 'END_FOR;' to close the FOR")
    this.expectKind('semi', "Expected ';' after END_FOR")
    return { kind: 'for', variable, from, to, by, body, line: keyword.line }
  }

  private parseWhile(): Statement {
    const keyword = this.next()
    const cond = this.parseExpr()
    this.expectKeyword('DO', "Expected 'DO' after the WHILE condition")
    const body = this.parseStatementsUntil('END_WHILE')
    this.expectKeyword('END_WHILE', "Expected 'END_WHILE;' to close the WHILE")
    this.expectKind('semi', "Expected ';' after END_WHILE")
    return { kind: 'while', cond, body, line: keyword.line }
  }

  parseExpr(): Expr {
    return this.parseOr()
  }

  private parseOr(): Expr {
    let left = this.parseXor()
    while (this.atKeyword('OR')) {
      const op = this.next()
      left = { kind: 'binary', op: 'OR', left, right: this.parseXor(), pos: op }
    }
    return left
  }

  private parseXor(): Expr {
    let left = this.parseAnd()
    while (this.atKeyword('XOR')) {
      const op = this.next()
      left = { kind: 'binary', op: 'XOR', left, right: this.parseAnd(), pos: op }
    }
    return left
  }

  private parseAnd(): Expr {
    let left = this.parseCompare()
    while (this.atKeyword('AND')) {
      const op = this.next()
      left = { kind: 'binary', op: 'AND', left, right: this.parseCompare(), pos: op }
    }
    return left
  }

  private parseCompare(): Expr {
    let left = this.parseAdd()
    while (this.peek().kind === 'op' && COMPARISONS.has(this.peek().text)) {
      const op = this.next()
      left = { kind: 'binary', op: op.text as BinaryOp, left, right: this.parseAdd(), pos: op }
    }
    return left
  }

  private parseAdd(): Expr {
    let left = this.parseMul()
    while (this.atOp('+', '-')) {
      const op = this.next()
      left = { kind: 'binary', op: op.text as BinaryOp, left, right: this.parseMul(), pos: op }
    }
    return left
  }

  private parseMul(): Expr {
    let left = this.parseUnary()
    for (;;) {
      if (this.atOp('*', '/')) {
        const op = this.next()
        left = { kind: 'binary', op: op.text as BinaryOp, left, right: this.parseUnary(), pos: op }
        continue
      }
      if (this.atKeyword('MOD')) {
        const op = this.next()
        left = { kind: 'binary', op: 'MOD', left, right: this.parseUnary(), pos: op }
        continue
      }
      return left
    }
  }

  private parseUnary(): Expr {
    if (this.atKeyword('NOT')) {
      const op = this.next()
      return { kind: 'unary', op: 'NOT' satisfies UnaryOp, operand: this.parseUnary(), pos: op }
    }
    if (this.atOp('-')) {
      const op = this.next()
      return { kind: 'unary', op: 'NEG', operand: this.parseUnary(), pos: op }
    }
    return this.parsePrimary()
  }

  private parsePrimary(): Expr {
    const token = this.peek()

    if (token.kind === 'boolLiteral') {
      this.next()
      return { kind: 'literal', literal: { kind: 'bool', value: token.text === 'TRUE' }, pos: token }
    }
    if (token.kind === 'timeLiteral') {
      this.next()
      const ms = parseTimeLiteral(token.text)
      if (ms === null) this.fail(token, `'${token.text}' is not a TIME literal. Write something like T#500ms or T#1m30s.`)
      return { kind: 'literal', literal: { kind: 'time', ms }, pos: token }
    }
    if (token.kind === 'intLiteral' || token.kind === 'realLiteral') {
      this.next()
      const value = Number(token.text)
      const tagType: 'INT' | 'DINT' | 'REAL' =
        token.kind === 'realLiteral' ? 'REAL' : value > 32_767 ? 'DINT' : 'INT'
      return { kind: 'literal', literal: { kind: 'number', value, tagType }, pos: token }
    }
    if (token.kind === 'typeName') {
      this.next()
      const to = token.text.toUpperCase() as TagType
      this.expectKind('lparen', `Expected '(' after ${to} to convert a value`)
      const operand = this.parseExpr()
      this.expectKind('rparen', `Expected ')' to close the ${to} conversion`)
      return { kind: 'convert', to, operand, pos: token }
    }
    if (token.kind === 'ident') {
      this.next()
      if (this.peek().kind === 'dot') {
        this.next()
        const member = this.expectKind('ident', `Expected a member name after '${token.text}.'`)
        return { kind: 'member', name: token.text, member: member.text, pos: token }
      }
      if (this.peek().kind !== 'lbracket') return { kind: 'ref', name: token.text, pos: token }
      this.next()
      const index = this.parseExpr()
      this.expectKind('rbracket', "Expected ']' to close the array index")
      return { kind: 'ref', name: token.text, index, pos: token }
    }
    if (token.kind === 'lparen') {
      this.next()
      const inner = this.parseExpr()
      this.expectKind('rparen', "Expected ')' to close the bracket")
      return inner
    }
    return this.fail(
      token,
      `Expected a Tag name, a number, a T# time or '(' here, but found ${describe(token)}`,
    )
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
  return new Parser(tokens).parseProgram()
}

function describe(token: Token): string {
  if (token.kind === 'eof') return 'the end of the program'
  return `'${token.text}'`
}
