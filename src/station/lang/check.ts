import type { Expr, ProgramAst, Statement } from './ast'
import type { Diagnostic, TagDecl, TagType } from '../types'

export interface CheckedAssign extends Statement {
  readonly targetTag: TagDecl
}

export interface CheckedProgram {
  readonly statements: readonly CheckedAssign[]
  readonly tagNames: readonly string[]
}

export class CheckError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'Check error')
  }
}

export function check(ast: ProgramAst, tags: readonly TagDecl[]): CheckedProgram {
  const byName = new Map<string, TagDecl>()
  for (const tag of tags) byName.set(tag.name.toUpperCase(), tag)
  const diagnostics: Diagnostic[] = []
  const statements: CheckedAssign[] = []

  const report = (pos: { line: number; column: number; length: number }, message: string) => {
    diagnostics.push({ line: pos.line, column: pos.column, length: Math.max(pos.length, 1), message })
  }

  const checkExpr = (expr: Expr): void => {
    switch (expr.kind) {
      case 'bool':
        return
      case 'ref': {
        const tag = byName.get(expr.name.toUpperCase())
        if (!tag) {
          report(expr.pos, `Unknown Tag '${expr.name}'. Declare it in the Tag Table first.`)
          return
        }
        if (tag.type !== 'BOOL') {
          report(expr.pos, `Expected BOOL but '${tag.name}' is ${tag.type}.`)
        }
        return
      }
      case 'not':
        checkExpr(expr.operand)
        return
      case 'binary':
        checkExpr(expr.left)
        checkExpr(expr.right)
        return
    }
  }

  for (const statement of ast.statements) {
    const targetTag = byName.get(statement.target.toUpperCase())
    if (!targetTag) {
      report(statement.targetPos, `Unknown Tag '${statement.target}' on the left of ':='.`)
      continue
    }
    if (targetTag.direction === 'input') {
      report(statement.targetPos, `'${targetTag.name}' is an input written by the Cell; a Program cannot write it.`)
      continue
    }
    if (targetTag.type !== 'BOOL') {
      report(statement.targetPos, `Expected BOOL but '${targetTag.name}' is ${targetTag.type as TagType}.`)
      continue
    }
    checkExpr(statement.expr)
    statements.push({ ...statement, targetTag })
  }

  if (diagnostics.length > 0) throw new CheckError(diagnostics)
  return { statements, tagNames: [...byName.values()].map((tag) => tag.name) }
}
