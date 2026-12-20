import type { FbType } from '../types'

/**
 * A ladder diagram as data.
 *
 * Ladder is a *picture of a boolean equation*: power flows from the left rail
 * through contacts that conduct or do not, and whatever it reaches is commanded.
 * That is why it lowers — a rung is not interpreted, it is rewritten as the
 * Structured Text it pictures, and the same checker and the same scan engine run
 * it. There is no second dialect of the language hiding in here.
 */

/**
 * A contact: a BOOL to read, and whether it conducts when that BOOL is TRUE
 * (normally open) or when it is FALSE (normally closed).
 *
 * `tag` is a reference, not just a Tag name: `Timer.Q` reads a block's output
 * the same way `OpenBtn` reads a Tag.
 */
export interface Contact {
  readonly kind: 'contact'
  readonly tag: string
  readonly negated: boolean
}

/** Contacts in series inside one parallel path. A path conducts when all of them do. */
export type LadderPath = readonly Condition[]

/** A condition is anything that conducts or does not: a contact, or a group of paths. */
export type Condition = Contact | Branch

/** Parallel paths: the branch conducts when any path does. */
export interface Branch {
  readonly kind: 'branch'
  readonly paths: readonly LadderPath[]
}

export type CoilMode = 'coil' | 'set' | 'reset'

/**
 * A coil: the output of a rung, written with the power that reached it.
 *
 * `coil` writes the power flow every Scan — it is the plain `( )`. `set` and
 * `reset` write only when powered, so they remember: they are the `(S)` and
 * `(R)` that make an `IF ... THEN ... := TRUE` a structure you can point at.
 */
export interface Coil {
  readonly kind: 'coil'
  readonly tag: string
  readonly mode: CoilMode
}

/** One parameter of a block box, as Structured Text source: `T#3s`, `TRUE`, `12`. */
export interface BoxParam {
  readonly name: string
  readonly value: string
}

/**
 * A function block box sitting in the rung. The rung's power flow feeds the
 * block's input parameter, and the block's output continues the rung — so a
 * timer can be one element of a logic chain rather than a line above it.
 */
export interface Box {
  readonly kind: 'box'
  readonly instance: string
  readonly fb: FbType
  readonly params: readonly BoxParam[]
}

export type LadderElement = Condition | Coil | Box

export interface Rung {
  readonly id: string
  readonly comment: string
  readonly elements: readonly LadderElement[]
}

export interface LadderDocument {
  readonly rungs: readonly Rung[]
}
