import type { Expr } from './lang/ast'
import type { CheckedProgram } from './lang/check'
import type { TagTable } from './tagTable'

export function execute(program: CheckedProgram, tags: TagTable): void {
  for (const statement of program.statements) {
    const value = evaluate(statement.expr, tags)
    tags.write(statement.targetTag.name, value)
    tags.markWritten(statement.targetTag.name, `line ${statement.line}`)
  }
}

function evaluate(expr: Expr, tags: TagTable): boolean {
  switch (expr.kind) {
    case 'bool':
      return expr.value
    case 'ref':
      return tags.readBool(expr.name)
    case 'not':
      return !evaluate(expr.operand, tags)
    case 'binary': {
      const left = evaluate(expr.left, tags)
      const right = evaluate(expr.right, tags)
      if (expr.op === 'AND') return left && right
      if (expr.op === 'OR') return left || right
      return left !== right
    }
  }
}
