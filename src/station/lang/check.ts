import type { BinaryOp, InstanceDecl, ProgramAst, Statement, TargetRef, UnaryOp } from './ast'
import type { Diagnostic, FbType, ScalarType, TagDecl } from '../types'
import { FB_SPECS, type FbSpec } from './fb'

/**
 * A checked expression carries its type, so the interpreter never has to guess
 * and never has to re-run the type rules at 10 ms per Scan.
 */
export type TypedExpr =
  | { readonly kind: 'literal'; readonly type: ScalarType; readonly value: boolean | number; readonly pos: PosLike }
  | {
      readonly kind: 'ref'
      readonly type: ScalarType
      readonly name: string
      readonly index?: TypedExpr | undefined
      readonly pos: PosLike
    }
  | {
      readonly kind: 'member'
      readonly type: ScalarType
      readonly instance: string
      readonly member: string
      readonly pos: PosLike
    }
  | {
      readonly kind: 'unary'
      readonly type: ScalarType
      readonly op: UnaryOp
      readonly operand: TypedExpr
      readonly pos: PosLike
    }
  | {
      readonly kind: 'binary'
      readonly type: ScalarType
      readonly op: BinaryOp
      readonly left: TypedExpr
      readonly right: TypedExpr
      readonly pos: PosLike
    }
  | { readonly kind: 'convert'; readonly type: ScalarType; readonly operand: TypedExpr; readonly pos: PosLike }

interface PosLike {
  readonly line: number
  readonly column: number
  readonly length: number
}

export type TypedStatement =
  | {
      readonly kind: 'call'
      readonly instance: string
      readonly fbType: FbType
      readonly args: readonly { readonly name: string; readonly expr: TypedExpr }[]
      readonly line: number
    }
  | {
      readonly kind: 'assign'
      readonly name: string
      readonly type: ScalarType
      readonly index?: TypedExpr | undefined
      readonly expr: TypedExpr
      readonly line: number
      readonly pos: PosLike
    }
  | {
      readonly kind: 'if'
      readonly branches: readonly { readonly cond: TypedExpr; readonly body: readonly TypedStatement[] }[]
      readonly otherwise?: readonly TypedStatement[] | undefined
      readonly line: number
    }
  | {
      readonly kind: 'case'
      readonly selector: TypedExpr
      readonly cases: readonly { readonly labels: readonly number[]; readonly body: readonly TypedStatement[] }[]
      readonly otherwise?: readonly TypedStatement[] | undefined
      readonly line: number
    }
  | {
      readonly kind: 'for'
      readonly name: string
      readonly from: TypedExpr
      readonly to: TypedExpr
      readonly by?: TypedExpr | undefined
      readonly body: readonly TypedStatement[]
      readonly line: number
      readonly pos: PosLike
    }
  | {
      readonly kind: 'while'
      readonly cond: TypedExpr
      readonly body: readonly TypedStatement[]
      readonly line: number
    }

export interface CheckedProgram {
  readonly instances: readonly InstanceDecl[]
  readonly statements: readonly TypedStatement[]
  readonly statementCount: number
}

export class CheckError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'Check error')
  }
}

const RANK: Record<string, number> = { BOOL: 0, INT: 1, DINT: 2, REAL: 3 }
const NUMERIC: readonly ScalarType[] = ['INT', 'DINT', 'REAL']

export const isNumeric = (type: ScalarType): boolean => NUMERIC.includes(type)

/** Levenshtein distance, small enough to inline: names are a dozen characters. */
function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row]
    for (let column = 1; column <= right.length; column += 1) {
      const substitution = previous[column - 1]! + (left[row - 1] === right[column - 1] ? 0 : 1)
      current[column] = Math.min(substitute3(substitution, previous[column]! + 1, current[column - 1]! + 1))
    }
    previous = current
  }
  return previous[right.length]!
}

const substitute3 = (a: number, b: number, c: number): number => Math.min(a, b, c)

const label = (type: ScalarType): string =>
  type === 'BOOL'
    ? 'a BOOL'
    : type === 'TIME'
      ? 'a TIME'
      : type === 'REAL'
        ? 'a REAL'
        : `an ${type}`

/** The wider of two numeric types: INT → DINT → REAL. */
export function promote(left: ScalarType, right: ScalarType): ScalarType {
  return RANK[left]! >= RANK[right]! ? left : right
}

export function check(ast: ProgramAst, tags: readonly TagDecl[]): CheckedProgram {
  /**
   * A hidden Tag is the simulator's own record of the process — the chamber's
   * true pressure, say — and it is deliberately outside the Program's
   * vocabulary: a Program that could read it would skip the card and the scale,
   * which is the whole Lesson. It is kept in `knownTags` so the refusal can say
   * *why* it is not there instead of calling it a typo.
   */
  const byName = new Map<string, TagDecl>()
  const knownTags = new Map<string, TagDecl>()
  for (const tag of tags) {
    knownTags.set(tag.name.toUpperCase(), tag)
    if (tag.hidden !== true) byName.set(tag.name.toUpperCase(), tag)
  }

  const diagnostics: Diagnostic[] = []
  let statementCount = 0

  /**
   * Enumeration members, resolved globally: `Standby` is a name, not a Tag.
   *
   * Two enums may share a member only when it means the same number in both — an
   * alarm list and the state it mirrors, or a command Tag and the position
   * feedback that answers it. A name that means two different numbers is an
   * error, because an expression could then mean two things and the checker
   * would have to guess. No Tag may be called by a member name either.
   */
  const enums = new Map<string, { readonly value: number; readonly owner: string }>()
  for (const tag of tags) {
    if (!tag.enum) continue
    tag.enum.forEach((member, index) => {
      const key = member.toUpperCase()
      const existing = enums.get(key)
      if (existing) {
        // The same name at the same number is the same place, and saying so in
        // two Tags is how this engine spells one shared type.
        if (existing.value !== index) {
          diagnostics.push({
            line: 1,
            column: 1,
            length: 1,
            message: `'${member}' is ${existing.value} in '${existing.owner}' and ${index} in '${tag.name}'. Two enumerations may share a member only when it means the same number in both.`,
          })
        }
        return
      }
      if (byName.has(key)) {
        diagnostics.push({
          line: 1,
          column: 1,
          length: 1,
          message: `Tag '${byName.get(key)?.name ?? member}' has the same name as a member of '${tag.name}'. Rename the Tag, or the member.`,
        })
        return
      }
      enums.set(key, { value: index, owner: tag.name })
    })
  }

  const report = (pos: PosLike, message: string): void => {
    diagnostics.push({ line: pos.line, column: pos.column, length: Math.max(pos.length, 1), message })
  }

  /**
   * A typo in a state name is the most common mistake in a state machine, and the
   * fix is not guessable from "Unknown Tag". So the message goes looking for the
   * nearest enumeration member and names the Tag it belongs to.
   */
  const nearest = (name: string): { readonly member: string; readonly owner: string } | null => {
    const wanted = name.toUpperCase()
    let best: { member: string; owner: string; distance: number } | null = null
    for (const tag of tags) {
      for (const member of tag.enum ?? []) {
        const distance = editDistance(wanted, member.toUpperCase())
        if (best === null || distance < best.distance) best = { member, owner: tag.name, distance }
      }
    }
    if (best === null || best.distance > 2) return null
    return { member: best.member, owner: best.owner }
  }

  const unknown = (name: string, pos: PosLike): null => {
    // A hidden Tag is not a typo: it exists, and the reason a Program cannot see
    // it is the lesson. Say that, rather than sending the learner to the table.
    const hidden = knownTags.get(name.toUpperCase())
    if (hidden?.hidden) {
      report(
        pos,
        hidden.hiddenNote ??
          `'${hidden.name}' is hidden: it is the simulator's record of the process itself, not a signal. Read the instrument instead.`,
      )
      return null
    }
    const hint = nearest(name)
    report(
      pos,
      hint === null
        ? `Unknown Tag '${name}'. Declare it in the Tag Table first.`
        : `Unknown name '${name}'. The nearest enumerated value is '${hint.member}', a member of '${hint.owner}'.`,
    )
    return null
  }

  // Instances and Tags share one namespace: 'DoorTimer.Q' must be unambiguous.
  const instances = new Map<string, InstanceDecl>()
  for (const declaration of ast.instances) {
    const key = declaration.name.toUpperCase()
    if (instances.has(key)) {
      report(declaration.pos, `Duplicate function block instance '${declaration.name}'. Give each instance its own name.`)
      continue
    }
    if (byName.has(key)) {
      report(declaration.pos, `'${declaration.name}' is already a Tag. An instance needs a name of its own.`)
      continue
    }
    instances.set(key, declaration)
  }

  const checkExpr = (expr: import('./ast').Expr): TypedExpr | null => {
    switch (expr.kind) {
      case 'literal': {
        const literal = expr.literal
        if (literal.kind === 'bool') return { kind: 'literal', type: 'BOOL', value: literal.value, pos: expr.pos }
        if (literal.kind === 'time') return { kind: 'literal', type: 'TIME', value: literal.ms, pos: expr.pos }
        return { kind: 'literal', type: literal.tagType, value: literal.value, pos: expr.pos }
      }

      case 'ref': {
        const tag = byName.get(expr.name.toUpperCase())
        if (!tag) {
          // Not a Tag: it may be an enumeration member, which is a number with a
          // name. Anything else is a typo, and the message says where to look.
          const member = enums.get(expr.name.toUpperCase())
          if (member) return { kind: 'literal', type: 'INT', value: member.value, pos: expr.pos }
          return unknown(expr.name, expr.pos)
        }

        let index: TypedExpr | undefined
        if (expr.index) {
          const checked = checkExpr(expr.index)
          if (!checked) return null
          if (checked.type !== 'INT' && checked.type !== 'DINT') {
            report(checked.pos, `An array index must be an INT or DINT, but this is ${label(checked.type)}.`)
            return null
          }
          index = checked
        }

        if (tag.arrayLength !== undefined && index === undefined) {
          report(
            expr.pos,
            `'${tag.name}' is an array of ${tag.arrayLength}. Index it, for example ${tag.name}[${tag.arrayFrom ?? 0}].`,
          )
          return null
        }
        if (tag.arrayLength === undefined && index !== undefined) {
          report(expr.pos, `'${tag.name}' is not an array, so it cannot be indexed.`)
          return null
        }
        return { kind: 'ref', type: tag.type, name: tag.name, index, pos: expr.pos }
      }

      case 'member': {
        const key = expr.name.toUpperCase()
        const declaration = instances.get(key)
        if (!declaration) {
          return byName.has(key)
            ? (report(expr.pos, `'${expr.name}' is a Tag, not a function block instance.`), null)
            : unknown(expr.name, expr.pos)
        }
        const spec: FbSpec = FB_SPECS[declaration.fbType]
        const type = spec.members[expr.member.toUpperCase()]
        if (type === undefined) {
          report(
            expr.pos,
            `${declaration.fbType} has no member '${expr.member}'. It has ${Object.keys(spec.members).join(', ')}.`,
          )
          return null
        }
        return { kind: 'member', type, instance: declaration.name, member: expr.member.toUpperCase(), pos: expr.pos }
      }

      case 'convert': {
        const operand = checkExpr(expr.operand)
        if (!operand) return null
        if (!isNumeric(operand.type) || !isNumeric(expr.to)) {
          report(
            expr.pos,
            `${expr.to}(…) converts numbers; ${label(operand.type)} cannot be converted to ${label(expr.to)}.`,
          )
          return null
        }
        return { kind: 'convert', type: expr.to, operand, pos: expr.pos }
      }

      case 'unary': {
        const operand = checkExpr(expr.operand)
        if (!operand) return null
        if (expr.op === 'NOT') {
          if (operand.type !== 'BOOL') {
            report(operand.pos, `NOT needs a BOOL, but this is ${label(operand.type)}.`)
            return null
          }
          return { kind: 'unary', type: 'BOOL', op: 'NOT', operand, pos: expr.pos }
        }
        if (!isNumeric(operand.type)) {
          report(operand.pos, `A minus sign needs a number, but this is ${label(operand.type)}.`)
          return null
        }
        return { kind: 'unary', type: operand.type, op: 'NEG', operand, pos: expr.pos }
      }

      case 'binary': {
        const left = checkExpr(expr.left)
        const right = checkExpr(expr.right)
        if (!left || !right) return null
        return checkBinary(expr.op, left, right, report)
      }
    }
  }

  const checkStatements = (statements: readonly Statement[]): TypedStatement[] => {
    const out: TypedStatement[] = []
    for (const statement of statements) {
      const checked = checkStatement(statement)
      if (checked) out.push(...checked)
    }
    return out
  }

  const checkTarget = (target: TargetRef, purpose: 'write' | 'loop'): { decl: TagDecl; index?: TypedExpr | undefined } | null => {
    const decl = byName.get(target.name.toUpperCase())
    if (!decl) return unknown(target.name, target.pos)

    let index: TypedExpr | undefined
    if (target.index) {
      const checked = checkExpr(target.index)
      if (!checked) return null
      if (checked.type !== 'INT' && checked.type !== 'DINT') {
        report(checked.pos, `An array index must be an INT or DINT, but this is ${label(checked.type)}.`)
        return null
      }
      index = checked
    }

    if (decl.arrayLength !== undefined && index === undefined) {
      report(
        target.pos,
        `'${decl.name}' is an array. Assign one element at a time, for example ${decl.name}[${decl.arrayFrom ?? 0}].`,
      )
      return null
    }
    if (decl.arrayLength === undefined && index !== undefined) {
      report(target.pos, `'${decl.name}' is not an array, so it cannot be indexed.`)
      return null
    }
    if (purpose === 'write' && decl.direction === 'input') {
      report(target.pos, `'${decl.name}' is an input written by the Cell; a Program cannot write it.`)
      return null
    }
    if (purpose === 'loop' && decl.type !== 'INT' && decl.type !== 'DINT') {
      report(target.pos, `A FOR loop counts with an INT or DINT Tag, but '${decl.name}' is ${label(decl.type)}.`)
      return null
    }
    return { decl, index }
  }

  const checkCall = (name: string, args: readonly { name: string; expr: import('./ast').Expr; pos: PosLike }[], line: number, pos: PosLike): TypedStatement[] => {
    const key = name.toUpperCase()
    const declaration = instances.get(key)
    if (!declaration) {
      report(
        pos,
        byName.has(key)
          ? `'${name}' is a Tag, not a function block instance.`
          : `Function block instance '${name}' is not declared. Add it inside VAR … END_VAR first.`,
      )
      return []
    }

    const spec = FB_SPECS[declaration.fbType]
    const checked: { name: string; expr: TypedExpr }[] = []

    for (const arg of args) {
      const paramName = arg.name.toUpperCase()
      const expected = spec.params[paramName]
      const expr = checkExpr(arg.expr)
      if (expected === undefined) {
        report(
          arg.pos,
          `${declaration.fbType} has no parameter '${arg.name}'. It has ${Object.keys(spec.params).join(', ')}.`,
        )
        continue
      }
      if (!expr) continue
      assignable(expr, { name: paramName, type: expected, direction: 'input' }, report)
      checked.push({ name: paramName, expr })
    }

    return [{ kind: 'call', instance: declaration.name, fbType: declaration.fbType, args: checked, line }]
  }

  const checkStatement = (statement: Statement): TypedStatement[] => {
    statementCount += 1

    switch (statement.kind) {
      case 'call':
        return checkCall(statement.name, statement.args, statement.line, statement.pos)
      case 'assign': {
        const target = checkTarget(statement.target, 'write')
        const expr = checkExpr(statement.expr)
        if (!target || !expr) return []
        const assigned = assignable(expr, target.decl, report)
        if (!assigned) return []
        return [
          {
            kind: 'assign',
            name: target.decl.name,
            type: target.decl.type,
            index: target.index,
            expr: assigned,
            line: statement.line,
            pos: statement.target.pos,
          },
        ]
      }

      case 'if': {
        const branches = statement.branches.map((branch) => ({
          cond: checkCond(branch.cond, 'IF'),
          body: checkStatements(branch.body),
        }))
        const otherwise = statement.otherwise ? checkStatements(statement.otherwise) : undefined
        const usable = branches.filter((branch): branch is { cond: TypedExpr; body: TypedStatement[] } => branch.cond !== null)
        return [{ kind: 'if', branches: usable, otherwise, line: statement.line }]
      }

      case 'case': {
        const selector = checkExpr(statement.selector)
        if (!selector) return []
        if (selector.type !== 'INT' && selector.type !== 'DINT') {
          report(selector.pos, `A CASE selector must be an INT or DINT, but this is ${label(selector.type)}.`)
          return []
        }
        const resolved = statement.cases.map((entry) => {
          const labels: number[] = []
          for (const label of entry.labels) {
            if (label.kind === 'number') {
              labels.push(label.value)
              continue
            }
            const member = enums.get(label.name.toUpperCase())
            if (!member) {
              unknown(label.name, label.pos)
              continue
            }
            labels.push(member.value)
          }
          return { labels, body: checkStatements(entry.body) }
        })
        return [
          {
            kind: 'case',
            selector,
            cases: resolved,
            otherwise: statement.otherwise ? checkStatements(statement.otherwise) : undefined,
            line: statement.line,
          },
        ]
      }

      case 'for': {
        const target = checkTarget(statement.variable, 'loop')
        const from = checkExpr(statement.from)
        const to = checkExpr(statement.to)
        const by = statement.by ? (checkExpr(statement.by) ?? undefined) : undefined
        const body = checkStatements(statement.body)
        if (!target || !from || !to || (statement.by && !by)) return []
        for (const bound of [from, to, ...(by ? [by] : [])]) {
          if (!isNumeric(bound.type)) {
            report(bound.pos, `A FOR loop bound must be a number, but this is ${label(bound.type)}.`)
            return []
          }
        }
        return [
          {
            kind: 'for',
            name: target.decl.name,
            from,
            to,
            by,
            body,
            line: statement.line,
            pos: statement.variable.pos,
          },
        ]
      }

      case 'while': {
        const cond = checkCond(statement.cond, 'WHILE')
        const body = checkStatements(statement.body)
        return cond ? [{ kind: 'while', cond, body, line: statement.line }] : []
      }
    }
  }

  function checkCond(cond: import('./ast').Expr, form: string): TypedExpr | null {
    const checked = checkExpr(cond)
    if (!checked) return null
    if (checked.type !== 'BOOL') {
      report(checked.pos, `The ${form} condition must be a BOOL, but this is ${label(checked.type)}.`)
      return null
    }
    return checked
  }

  /** Reports a narrowing or a type-family mismatch, and returns the expression to keep. */
  const assignable = (expr: TypedExpr, decl: TagDecl, reportFn: typeof report): TypedExpr | null => {
    if (expr.type === decl.type) return expr

    if (isNumeric(expr.type) && isNumeric(decl.type)) {
      if (RANK[expr.type]! <= RANK[decl.type]!) return expr
      reportFn(
        expr.pos,
        `Cannot assign ${label(expr.type)} to '${decl.name}', which is ${label(decl.type)}. ` +
          `Use ${decl.type}(…) to convert it on purpose, or widen the Tag to ${expr.type} in the Tag Table.`,
      )
      return null
    }

    if (decl.type === 'TIME' || expr.type === 'TIME') {
      reportFn(
        expr.pos,
        `Cannot assign ${label(expr.type)} to '${decl.name}', which is ${label(decl.type)}. ` +
          'A TIME is not a plain number, and only TIME(…) arithmetic produces one.',
      )
      return null
    }

    reportFn(expr.pos, `Cannot assign ${label(expr.type)} to '${decl.name}', which is ${label(decl.type)}.`)
    return null
  }

  const statements = checkStatements(ast.statements)
  if (diagnostics.length > 0) throw new CheckError(diagnostics)
  return { instances: [...instances.values()], statements, statementCount }
}

function checkBinary(
  op: BinaryOp,
  left: TypedExpr,
  right: TypedExpr,
  report: (pos: PosLike, message: string) => void,
): TypedExpr | null {
  const pos = left.pos
  const kindOf = (type: ScalarType): string => (type === 'TIME' ? 'a TIME' : RANK[type] === undefined ? type : `a ${type}`)

  if (op === 'AND' || op === 'OR' || op === 'XOR') {
    for (const side of [left, right]) {
      if (side.type !== 'BOOL') {
        report(side.pos, `${op} links BOOLs, but this is ${kindOf(side.type)}. Compare numbers with > or = instead.`)
        return null
      }
    }
    return { kind: 'binary', type: 'BOOL', op, left, right, pos }
  }

  if (op === '=' || op === '<>') {
    if (left.type !== right.type && !(isNumeric(left.type) && isNumeric(right.type))) {
      report(pos, `Cannot compare ${kindOf(left.type)} with ${kindOf(right.type)}.`)
      return null
    }
    return { kind: 'binary', type: 'BOOL', op, left, right, pos }
  }

  if (op === '<' || op === '>' || op === '<=' || op === '>=') {
    const comparable =
      (isNumeric(left.type) && isNumeric(right.type)) || (left.type === 'TIME' && right.type === 'TIME')
    if (!comparable) {
      report(pos, `Cannot compare ${kindOf(left.type)} with ${kindOf(right.type)} using ${op}.`)
      return null
    }
    return { kind: 'binary', type: 'BOOL', op, left, right, pos }
  }

  if (op === 'MOD') {
    if (!isNumeric(left.type) || !isNumeric(right.type) || left.type === 'REAL' || right.type === 'REAL') {
      report(pos, 'MOD works on INT and DINT only.')
      return null
    }
    return { kind: 'binary', type: promote(left.type, right.type), op, left, right, pos }
  }

  // Arithmetic: + - * /
  if (left.type === 'TIME' || right.type === 'TIME') {
    const result = checkTimeArithmetic(op, left, right)
    if (!result) {
      report(
        pos,
        op === '*' || op === '/'
          ? 'TIME arithmetic allows TIME × a number and TIME ÷ a number. Multiply a number by a number first.'
          : `Cannot mix a TIME with ${kindOf(left.type === 'TIME' ? right.type : left.type)} using ${op}. ` +
            'Add a TIME to a TIME, or convert the number with TIME(…).',
      )
      return null
    }
    return result
  }

  if (!isNumeric(left.type) || !isNumeric(right.type)) {
    const bad = !isNumeric(left.type) ? left : right
    report(
      bad.pos,
      `${op} needs numbers, but this is ${kindOf(bad.type)}. ` +
        (bad.type === 'BOOL' ? 'Use AND, OR or NOT for Bools.' : ''),
    )
    return null
  }

  return { kind: 'binary', type: promote(left.type, right.type), op, left, right, pos }
}

function checkTimeArithmetic(op: BinaryOp, left: TypedExpr, right: TypedExpr): TypedExpr | null {
  const pos = left.pos
  const time = (expr: TypedExpr) => expr.type === 'TIME'
  if ((op === '+' || op === '-') && time(left) && time(right)) {
    return { kind: 'binary', type: 'TIME', op, left, right, pos }
  }
  if (op === '*') {
    if (time(left) && isNumeric(right.type) && right.type !== 'REAL') {
      return { kind: 'binary', type: 'TIME', op, left, right, pos }
    }
    if (time(right) && isNumeric(left.type) && left.type !== 'REAL') {
      return { kind: 'binary', type: 'TIME', op, left, right, pos }
    }
  }
  if (op === '/' && time(left) && isNumeric(right.type) && right.type !== 'REAL') {
    return { kind: 'binary', type: 'TIME', op, left, right, pos }
  }
  return null
}
