import type { ScanSnapshot } from '../types'
import { flowOf } from './flow'
import type { Condition, LadderDocument } from './types'

/**
 * Where the power is, right now.
 *
 * A rung is a picture of a boolean expression, so a Snapshot is enough to light
 * it up: every contact conducts or it does not, and what the rung has reached so
 * far is the power flowing out of it. Nothing is remembered between calls — the
 * lights on the diagram are a reading of the Tags of one Scan, not a simulation
 * of their own.
 */

export interface ElementPower {
  /**
   * For a contact: whether power leaves it. For a branch: whether any path
   * conducts. For a coil or a box: whether power reaches it, which is the
   * question an operator is asking when they look at a coil.
   */
  readonly powered: boolean
  /** For a branch: the power at every element of every parallel path, in order. */
  readonly paths?: readonly (readonly ElementPower[])[]
}

export interface RungPower {
  readonly rungId: string
  readonly elements: readonly ElementPower[]
}

export type PowerSnapshot = Pick<ScanSnapshot, 'values' | 'instances'>

/** `OpenBtn` reads a Tag; `Timer.Q` reads a block's member. Both are names a Program may use. */
export function reader(snapshot: PowerSnapshot): (reference: string) => boolean {
  const values = new Map<string, unknown>()
  for (const [name, value] of Object.entries(snapshot.values)) values.set(name.toUpperCase(), value)
  const instances = new Map<string, Record<string, unknown>>()
  for (const [name, members] of Object.entries(snapshot.instances)) {
    const upper: Record<string, unknown> = {}
    for (const [member, value] of Object.entries(members)) upper[member.toUpperCase()] = value
    instances.set(name.toUpperCase(), upper)
  }

  return (reference) => {
    const text = reference.trim()
    const dot = text.indexOf('.')
    if (dot > 0) {
      const instance = instances.get(text.slice(0, dot).toUpperCase())
      if (instance === undefined) return false
      return instance[text.slice(dot + 1).toUpperCase()] === true
    }
    return values.get(text.toUpperCase()) === true
  }
}

export function energise(doc: LadderDocument, snapshot: PowerSnapshot): readonly RungPower[] {
  const read = reader(snapshot)

  const chain = (items: readonly Condition[], incoming: boolean): { power: boolean; elements: ElementPower[] } => {
    const elements: ElementPower[] = []
    let power = incoming
    for (const item of items) {
      if (item.kind === 'contact') {
        const conducts = read(item.tag) !== item.negated
        power = power && conducts
        elements.push({ powered: power })
        continue
      }
      const paths: ElementPower[][] = []
      let reached = false
      for (const path of item.paths) {
        const result = chain(path, power)
        paths.push(result.elements)
        reached = reached || result.power
      }
      // Each path already starts from the power arriving at the branch, so the
      // branch's output is their OR.
      power = item.paths.length === 0 ? false : reached
      elements.push({ powered: power, paths })
    }
    return { power, elements }
  }

  return doc.rungs.map((rung) => {
    const elements: ElementPower[] = []
    let power = true
    for (const element of rung.elements) {
      if (element.kind === 'contact' || element.kind === 'branch') {
        const result = chain([element], power)
        const evaluated = result.elements[0]
        if (evaluated !== undefined) elements.push(evaluated)
        power = result.power
        continue
      }
      elements.push({ powered: power })
      if (element.kind === 'box') {
        const flow = flowOf(element.fb)
        power = flow === undefined ? false : read(`${element.instance}.${flow.flowOut}`)
      }
      // Nothing flows past a coil: whatever follows it in a malformed rung is
      // powered by the rail again, which is how the lowerer reads it too.
      if (element.kind === 'coil') power = true
    }
    return { rungId: rung.id, elements }
  })
}
