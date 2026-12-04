export interface Pos {
  readonly line: number
  readonly column: number
  readonly length: number
}

export type Expr =
  | { readonly kind: 'bool'; readonly value: boolean; readonly pos: Pos }
  | { readonly kind: 'ref'; readonly name: string; readonly pos: Pos }
  | { readonly kind: 'not'; readonly operand: Expr; readonly pos: Pos }
  | { readonly kind: 'binary'; readonly op: 'AND' | 'OR' | 'XOR'; readonly left: Expr; readonly right: Expr; readonly pos: Pos }

export interface AssignStatement {
  readonly kind: 'assign'
  readonly target: string
  readonly targetPos: Pos
  readonly expr: Expr
  readonly line: number
}

export type Statement = AssignStatement

export interface ProgramAst {
  readonly statements: readonly Statement[]
}
