import type { FbType } from '../types'
import { defaultParams } from './flow'
import type { Box, Branch, Coil, CoilMode, Contact, LadderDocument, LadderElement, Rung } from './types'

/**
 * Editing a ladder document, as pure functions.
 *
 * None of this renders anything: it is the part of the editor that decides what
 * "add a contact" means to a diagram, which is where the surprises live. The
 * surprises are in `addElement`: a contact added to a finished rung belongs
 * *before* the coil, not after it, and a second coil belongs at the end of the
 * rung, replacing the first rather than trailing it.
 */

export const newContact = (tag = '', negated = false): Contact => ({ kind: 'contact', tag, negated })
export const newCoil = (tag = '', mode: CoilMode = 'coil'): Coil => ({ kind: 'coil', tag, mode })
export const newBranch = (): Branch => ({ kind: 'branch', paths: [[newContact()]] })
export const newBox = (fb: FbType, instance: string): Box => ({
  kind: 'box',
  instance,
  fb,
  params: defaultParams(fb),
})

/** A name no other box in the document is using: `TON_1`, `TON_2`, … */
export function uniqueInstance(doc: LadderDocument, fb: FbType): string {
  const used = new Set<string>()
  for (const rung of doc.rungs) {
    for (const element of rung.elements) {
      if (element.kind === 'box') used.add(element.instance.trim().toUpperCase())
    }
  }
  for (let n = 1; ; n += 1) {
    const name = `${fb}_${n}`
    if (!used.has(name.toUpperCase())) return name
  }
}

/** A rung a learner can work on immediately: one contact, one coil, waiting for two Tags. */
export const newRung = (id: string): Rung => ({ id, comment: '', elements: [newContact(), newCoil()] })

const nextRungId = (doc: LadderDocument): string => {
  const ids = new Set(doc.rungs.map((rung) => rung.id))
  for (let n = 1; ; n += 1) {
    if (!ids.has(`rung-${n}`)) return `rung-${n}`
  }
}

export const addRung = (doc: LadderDocument): LadderDocument => ({
  rungs: [...doc.rungs, newRung(nextRungId(doc))],
})

export const removeRung = (doc: LadderDocument, rungIndex: number): LadderDocument => ({
  rungs: doc.rungs.filter((_, index) => index !== rungIndex),
})

export const replaceRung = (doc: LadderDocument, rungIndex: number, rung: Rung): LadderDocument => ({
  rungs: doc.rungs.map((existing, index) => (index === rungIndex ? rung : existing)),
})

export const setRungComment = (doc: LadderDocument, rungIndex: number, comment: string): LadderDocument =>
  replaceRung(doc, rungIndex, { ...doc.rungs[rungIndex]!, comment })

/**
 * Add an element to a rung, in the place a rung can hold it:
 * a coil replaces a coil already at the end; anything else goes in front of a
 * closing coil, because a rung ends in its output.
 */
export const addElement = (doc: LadderDocument, rungIndex: number, element: LadderElement): LadderDocument => {
  const rung = doc.rungs[rungIndex]
  if (rung === undefined) return doc
  const elements = rung.elements
  const last = elements[elements.length - 1]
  const endsInCoil = last?.kind === 'coil'

  if (element.kind === 'coil') {
    const next = endsInCoil ? [...elements.slice(0, -1), element] : [...elements, element]
    return replaceRung(doc, rungIndex, { ...rung, elements: next })
  }
  const next = endsInCoil ? [...elements.slice(0, -1), element, last] : [...elements, element]
  return replaceRung(doc, rungIndex, { ...rung, elements: next })
}

export const replaceElement = (
  doc: LadderDocument,
  rungIndex: number,
  elementIndex: number,
  element: LadderElement,
): LadderDocument => {
  const rung = doc.rungs[rungIndex]
  if (rung === undefined) return doc
  return replaceRung(doc, rungIndex, {
    ...rung,
    elements: rung.elements.map((existing, index) => (index === elementIndex ? element : existing)),
  })
}

export const removeElement = (doc: LadderDocument, rungIndex: number, elementIndex: number): LadderDocument => {
  const rung = doc.rungs[rungIndex]
  if (rung === undefined) return doc
  return replaceRung(doc, rungIndex, {
    ...rung,
    elements: rung.elements.filter((_, index) => index !== elementIndex),
  })
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A ladder document read back out of storage is untrusted input: an editor
 * upgrade or a hand-edited value must not be able to crash the page, so a
 * malformed document is refused whole and the Lab's own starting ladder is used.
 */
export function isLadderDocument(value: unknown): value is LadderDocument {
  if (!isRecord(value) || !Array.isArray(value.rungs)) return false
  return value.rungs.every(isRung)
}

function isRung(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || typeof value.comment !== 'string') return false
  return Array.isArray(value.elements) && value.elements.every(isElement)
}

function isElement(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.kind === 'contact') return typeof value.tag === 'string' && typeof value.negated === 'boolean'
  if (value.kind === 'coil') return typeof value.tag === 'string' && (value.mode === 'coil' || value.mode === 'set' || value.mode === 'reset')
  if (value.kind === 'branch') {
    return Array.isArray(value.paths) && value.paths.every((path) => Array.isArray(path) && path.every(isCondition))
  }
  if (value.kind === 'box') {
    return (
      typeof value.instance === 'string' &&
      typeof value.fb === 'string' &&
      Array.isArray(value.params) &&
      value.params.every((param) => isRecord(param) && typeof param.name === 'string' && typeof param.value === 'string')
    )
  }
  return false
}

function isCondition(value: unknown): boolean {
  if (!isRecord(value)) return false
  return value.kind === 'contact' || value.kind === 'branch' ? isElement(value) : false
}
