import type { CheckedProgram, TypedExpr, TypedStatement } from './lang/check'
import { boundsOf, boundsText, type TagTable } from './tagTable'
import type { ScalarType, TagValue } from './types'
import { executeFb, readMember, type FbState } from './lang/fb'

/**
 * A Program that cannot finish a Scan must not freeze the tab. It gets a fault:
 * the Station stops in place, the learner sees the message and the line.
 */
export class RuntimeFault extends Error {
  constructor(
    readonly line: number | null,
    message: string,
  ) {
    super(message)
  }
}

/** One Scan may run this many iterations of a single loop before we call it a runaway. */
export const LOOP_ITERATION_LIMIT = 10_000
/** One Scan may run this many statement executions in total. */
export const SCAN_STATEMENT_LIMIT = 200_000

export interface ExecuteOptions {
  readonly loopLimit?: number
  readonly statementLimit?: number
  /** How much Sim Time one Scan covers; timers measure in it. */
  readonly deltaMs?: number
  /** Instance state, keyed by the name declared in VAR. */
  readonly instances?: ReadonlyMap<string, FbState>
}

interface Context {
  readonly tags: TagTable
  readonly instances: ReadonlyMap<string, FbState> | undefined
  readonly deltaMs: number
  iterations: number
  statements: number
  readonly loopLimit: number
  readonly statementLimit: number
}

export function execute(program: CheckedProgram, tags: TagTable, options: ExecuteOptions = {}): void {
  const context: Context = {
    tags,
    instances: options.instances,
    deltaMs: options.deltaMs ?? 0,
    iterations: 0,
    statements: 0,
    loopLimit: options.loopLimit ?? LOOP_ITERATION_LIMIT,
    statementLimit: options.statementLimit ?? SCAN_STATEMENT_LIMIT,
  }
  runBlock(program.statements, context)
}

function runBlock(statements: readonly TypedStatement[], context: Context): void {
  for (const statement of statements) {
    context.statements += 1
    if (context.statements > context.statementLimit) {
      throw new RuntimeFault(
        statement.line,
        `This Scan ran ${context.statementLimit} statements and is still going. The Station stopped the Scan.`,
      )
    }
    runStatement(statement, context)
  }
}

function runStatement(statement: TypedStatement, context: Context): void {
  switch (statement.kind) {
    case 'call': {
      const state = context.instances?.get(statement.instance.toUpperCase())
      if (!state) {
        throw new RuntimeFault(
          statement.line,
          `Function block instance '${statement.instance}' has no state. Reload the Program.`,
        )
      }
      for (const arg of statement.args) {
        const value = evaluate(arg.expr, context)
        state.values[arg.name] = statement.fbType === 'TON' || statement.fbType === 'TOF' || statement.fbType === 'TP'
          ? value
          : typeof value === 'number' && (arg.name === 'PV')
            ? Math.trunc(value)
            : value
      }
      executeFb(state, context.deltaMs)
      return
    }

    case 'assign': {
      const index = statement.index ? toIndex(evaluate(statement.index, context), statement.line) : undefined
      const value = coerce(evaluate(statement.expr, context), statement.type, statement.line)
      if (index !== undefined) boundedIndex(context.tags, statement.name, index, statement.line)
      context.tags.writeAt(statement.name, index, value)
      context.tags.markWritten(statement.name, `line ${statement.line}`, index)
      return
    }

    case 'if': {
      for (const branch of statement.branches) {
        if (evaluate(branch.cond, context) === true) {
          runBlock(branch.body, context)
          return
        }
      }
      if (statement.otherwise) runBlock(statement.otherwise, context)
      return
    }

    case 'case': {
      const selector = Number(evaluate(statement.selector, context))
      for (const entry of statement.cases) {
        if (entry.labels.includes(selector)) {
          runBlock(entry.body, context)
          return
        }
      }
      if (statement.otherwise) runBlock(statement.otherwise, context)
      return
    }

    case 'for': {
      const from = Number(evaluate(statement.from, context))
      const to = Number(evaluate(statement.to, context))
      const by = statement.by ? Number(evaluate(statement.by, context)) : 1
      if (by === 0) {
        throw new RuntimeFault(
          statement.line,
          'This FOR loop steps BY 0, so it can never reach its end. Give it a non-zero step, for example BY 1.',
        )
      }
      context.iterations = 0
      const countsUp = by > 0
      let counter = from
      while (countsUp ? counter <= to : counter >= to) {
        checkLoop(context, 'FOR', statement.line)
        context.tags.writeAt(statement.name, undefined, counter)
        context.tags.markWritten(statement.name, `line ${statement.line}`)
        runBlock(statement.body, context)
        counter = Number(context.tags.readScalar(statement.name)) + by
      }
      return
    }

    case 'while': {
      context.iterations = 0
      while (evaluate(statement.cond, context) === true) {
        checkLoop(context, 'WHILE', statement.line)
        runBlock(statement.body, context)
      }
      return
    }
  }
}

function checkLoop(context: Context, form: string, line: number): void {
  context.iterations += 1
  if (context.iterations > context.loopLimit) {
    throw new RuntimeFault(
      line,
      `This ${form} loop ran ${context.loopLimit} times in one Scan and its condition is still TRUE. ` +
        'Nothing inside the loop ended it, so the Station stopped the Scan instead of freezing.',
    )
  }
}

function evaluate(expr: TypedExpr, context: Context): boolean | number {
  switch (expr.kind) {
    case 'literal':
      return expr.value

    case 'member': {
      const state = context.instances?.get(expr.instance.toUpperCase())
      if (!state) throw new RuntimeFault(expr.pos.line, `Instance '${expr.instance}' has no state. Reload the Program.`)
      return readMember(state, expr.member)
    }

    case 'ref': {
      const index = expr.index ? toIndex(evaluate(expr.index, context), expr.pos.line) : undefined
      if (index === undefined) return context.tags.readScalar(expr.name)
      return boundedIndex(context.tags, expr.name, index, expr.pos.line)
    }

    case 'convert': {
      const value = Number(evaluate(expr.operand, context))
      return expr.type === 'REAL' ? value : Math.trunc(value)
    }

    case 'unary': {
      const value = evaluate(expr.operand, context)
      if (expr.op === 'NOT') return value !== true
      return -Number(value)
    }

    case 'binary': {
      if (expr.op === 'AND') return evaluate(expr.left, context) === true && evaluate(expr.right, context) === true
      if (expr.op === 'OR') return evaluate(expr.left, context) === true || evaluate(expr.right, context) === true
      if (expr.op === 'XOR') return (evaluate(expr.left, context) === true) !== (evaluate(expr.right, context) === true)

      const left = Number(evaluate(expr.left, context))
      const right = Number(evaluate(expr.right, context))

      switch (expr.op) {
        case '=':
          return left === right
        case '<>':
          return left !== right
        case '<':
          return left < right
        case '>':
          return left > right
        case '<=':
          return left <= right
        case '>=':
          return left >= right
        case '+':
          return left + right
        case '-':
          return left - right
        case '*':
          return left * right
        case '/':
          if (right === 0) {
            throw new RuntimeFault(
              expr.pos.line,
              'Division by zero. Check the divisor: in this Scan it was 0, so the result is not a number.',
            )
          }
          return expr.type === 'REAL' ? left / right : Math.trunc(left / right)
        case 'MOD':
          if (right === 0) {
            throw new RuntimeFault(expr.pos.line, 'MOD by zero. The divisor was 0 in this Scan.')
          }
          return Math.trunc(left) % Math.trunc(right)
        default:
          throw new RuntimeFault(expr.pos.line ?? null, `The operator '${String(expr.op)}' is not implemented yet.`)
      }
    }
  }
}

function coerce(value: boolean | number, type: ScalarType, line: number): boolean | number {
  if (type === 'BOOL') {
    if (typeof value === 'boolean') return value
    throw new RuntimeFault(line, 'A BOOL was expected here but the expression produced a number.')
  }
  const number = typeof value === 'boolean' ? Number(value) : value
  return type === 'REAL' ? number : Math.trunc(number)
}

function toIndex(value: boolean | number, line: number): number {
  if (typeof value !== 'number') throw new RuntimeFault(line, 'An array index must be a number.')
  return Math.trunc(value)
}

function boundedIndex(tags: TagTable, name: string, index: number, line: number): TagValue {
  const decl = tags.entry(name).decl
  if (decl.arrayLength === undefined) return tags.readAt(name, index)
  const { from, to } = boundsOf(decl)
  if (index < from || index > to) {
    throw new RuntimeFault(
      line,
      `Index ${index} is outside '${name}', which runs from ${boundsText(decl)}. ` +
        `A FOUP has slots ${boundsText(decl)}; there is no slot ${index}.`,
    )
  }
  return tags.readAt(name, index)
}
