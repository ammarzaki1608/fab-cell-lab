import type { TagDecl, TagSnapshotValue, TagValue } from './types'

export interface TagEntry {
  readonly decl: TagDecl
  value: TagValue
  elements: TagValue[] | null
  lastWriter: string | null
}

const isBool = (decl: TagDecl): boolean => decl.type === 'BOOL'

function startValue(decl: TagDecl): TagValue {
  return decl.initial ?? (isBool(decl) ? false : 0)
}

/** ARRAY[1..25] is 1-based; a Tag that says nothing about bounds is 0-based. */
export const lowerBoundOf = (decl: TagDecl): number => decl.arrayFrom ?? 0

export const boundsOf = (decl: TagDecl): { from: number; to: number } => {
  const from = lowerBoundOf(decl)
  return { from, to: from + (decl.arrayLength ?? 1) - 1 }
}

/** "1 to 25" — the phrase every out-of-range message uses. */
export const boundsText = (decl: TagDecl): string => {
  const { from, to } = boundsOf(decl)
  return `${from} to ${to}`
}

export class TagTable {
  private readonly entries = new Map<string, TagEntry>()
  /** Forced value, plus the field value it replaced, so release can restore it. */
  private readonly forced = new Map<string, { value: TagValue; field: TagValue }>()

  constructor(decls: readonly TagDecl[]) {
    for (const decl of decls) {
      const key = keyOf(decl.name)
      if (this.entries.has(key)) throw new Error(`Duplicate Tag '${decl.name}' in the Tag Table`)
      this.entries.set(key, {
        decl,
        value: startValue(decl),
        elements:
          decl.arrayLength === undefined
            ? null
            : new Array<TagValue>(decl.arrayLength).fill(startValue(decl)),
        
        lastWriter: null,
      })
    }
  }

  entry(name: string): TagEntry {
    const found = this.entries.get(keyOf(name))
    if (!found) throw new Error(`Unknown Tag '${name}'`)
    return found
  }

  read(name: string): TagSnapshotValue {
    const entry = this.entry(name)
    return entry.elements ? [...entry.elements] : entry.value
  }

  readScalar(name: string): TagValue {
    return this.entry(name).value
  }

  /** Reads one element of an array, or the scalar itself. */
  readAt(name: string, index: number): TagValue {
    const entry = this.entry(name)
    if (!entry.elements) return entry.value
    const offset = index - lowerBoundOf(entry.decl)
    return entry.elements[offset] ?? startValue(entry.decl)
  }

  /** A write from a Mechanism. A forced Tag ignores it until released. */
  write(name: string, value: TagValue): void {
    const entry = this.entry(name)
    if (this.forced.has(keyOf(name))) return
    entry.value = value
  }

  writeAt(name: string, index: number | undefined, value: TagValue): void {
    const entry = this.entry(name)
    if (index === undefined) {
      entry.value = value
      return
    }
    if (!entry.elements) throw new Error(`'${entry.decl.name}' is not an array`)
    const { from, to } = boundsOf(entry.decl)
    if (index < from || index > to) {
      throw new RangeError(
        `Index ${index} is outside '${entry.decl.name}', which runs from ${boundsText(entry.decl)}.`,
      )
    }
    entry.elements[index - from] = value
  }

  force(name: string, value: TagValue): void {
    const entry = this.entry(name)
    const existing = this.forced.get(keyOf(name))
    // Forcing again keeps the original field value: unforcing must return the
    // signal to its field, not to the last thing the operator typed.
    this.forced.set(keyOf(name), { value, field: existing ? existing.field : entry.value })
    entry.value = value
  }

  release(name: string): void {
    const entry = this.entry(name)
    const existing = this.forced.get(keyOf(name))
    this.forced.delete(keyOf(name))
    // A released input goes back to its field value. Leaving the forced value
    // behind would make an emergency stop that nothing re-drives stay latched.
    if (existing) entry.value = existing.field
  }

  forcedTags(): string[] {
    return [...this.forced.keys()].map((key) => this.entries.get(key)!.decl.name)
  }

  readBool(name: string): boolean {
    return this.read(name) === true
  }

  writeFromBundle(name: string, value: TagValue): void {
    this.entry(name).value = value
  }

  markWritten(name: string, writer: string, index?: number): void {
    const entry = this.entry(name)
    entry.lastWriter = index === undefined ? writer : `${writer} → [${index}]`
  }

  values(): Record<string, TagSnapshotValue> {
    const out: Record<string, TagSnapshotValue> = {}
    for (const entry of this.entries.values()) {
      out[entry.decl.name] = entry.elements ? [...entry.elements] : entry.value
    }
    return out
  }

  writers(): Record<string, string | null> {
    const out: Record<string, string | null> = {}
    for (const entry of this.entries.values()) out[entry.decl.name] = entry.lastWriter
    return out
  }

  reset(): void {
    this.forced.clear()
    for (const entry of this.entries.values()) {
      entry.value = startValue(entry.decl)
      entry.elements =
        entry.decl.arrayLength === undefined
          ? null
          : new Array<TagValue>(entry.decl.arrayLength).fill(startValue(entry.decl))
      entry.lastWriter = null
    }
  }
}

function keyOf(name: string): string {
  return name.toUpperCase()
}
