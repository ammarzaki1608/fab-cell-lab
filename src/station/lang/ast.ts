import type { FbType, TagType } from '../types'

export interface Pos {
  readonly line: number
  readonly column: number
  readonly length: number
}

export type BinaryOp =
  | 'AND'
  | 'OR'
  | 'XOR'
  | '='
  | '<>'
  | '<'
  | '>'
  | '<='
  | '>='
  | '+'
  | '-'
  | '*'
  | '/'
  | 'MOD'

export type UnaryOp = 'NOT' | 'NEG'

export type Literal =
  | { readonly kind: 'bool'; readonly value: boolean }
  | { readonly kind: 'number'; readonly value: number; readonly tagType: 'INT' | 'DINT' | 'REAL' }
  | { readonly kind: 'time'; readonly ms: number }

export type Expr =
  | { readonly kind: 'literal'; readonly literal: Literal; readonly pos: Pos }
  | { readonly kind: 'ref'; readonly name: string; readonly index?: Expr | undefined; readonly pos: Pos }
  | { readonly kind: 'member'; readonly name: string; readonly member: string; readonly pos: Pos }
  | { readonly kind: 'unary'; readonly op: UnaryOp; readonly operand: Expr; readonly pos: Pos }
  | {
      readonly kind: 'binary'
      readonly op: BinaryOp
      readonly left: Expr
      readonly right: Expr
      readonly pos: Pos
    }
  | { readonly kind: 'convert'; readonly to: TagType; readonly operand: Expr; readonly pos: Pos }

export interface TargetRef {
  readonly name: string
  readonly index?: Expr | undefined
  readonly pos: Pos
}

export interface InstanceDecl {
  readonly name: string
  readonly fbType: FbType
  readonly pos: Pos
}

/** A CASE label is a number, or a name the checker resolves (an enum member). */
export type CaseLabel =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'name'; readonly name: string; readonly pos: Pos }

export type Statement =
  | {
      readonly kind: 'call'
      readonly name: string
      readonly args: readonly { readonly name: string; readonly expr: Expr; readonly pos: Pos }[]
      readonly pos: Pos
      readonly line: number
    }
  | { readonly kind: 'assign'; readonly target: TargetRef; readonly expr: Expr; readonly line: number }
  | {
      readonly kind: 'if'
      readonly branches: readonly { readonly cond: Expr; readonly body: readonly Statement[] }[]
      readonly otherwise?: readonly Statement[] | undefined
      readonly line: number
    }
  | {
      readonly kind: 'case'
      readonly selector: Expr
      readonly cases: readonly { readonly labels: readonly CaseLabel[]; readonly body: readonly Statement[] }[]
      readonly otherwise?: readonly Statement[] | undefined
      readonly line: number
    }
  | {
      readonly kind: 'for'
      readonly variable: TargetRef
      readonly from: Expr
      readonly to: Expr
      readonly by?: Expr | undefined
      readonly body: readonly Statement[]
      readonly line: number
    }
  | {
      readonly kind: 'while'
      readonly cond: Expr
      readonly body: readonly Statement[]
      readonly line: number
    }

export interface ProgramAst {
  readonly instances: readonly InstanceDecl[]
  readonly statements: readonly Statement[]
}
