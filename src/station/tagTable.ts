import type { TagDecl, TagValue } from './types'

export interface TagEntry {
  readonly decl: TagDecl
  value: TagValue
  lastWriter: string | null
}

export class TagTable {
  private readonly entries = new Map<string, TagEntry>()

  constructor(decls: readonly TagDecl[]) {
    for (const decl of decls) {
      const key = keyOf(decl.name)
      if (this.entries.has(key)) throw new Error(`Duplicate Tag '${decl.name}' in the Tag Table`)
      this.entries.set(key, { decl, value: decl.type === 'BOOL' ? false : 0, lastWriter: null })
    }
  }

  entry(name: string): TagEntry {
    const found = this.entries.get(keyOf(name))
    if (!found) throw new Error(`Unknown Tag '${name}'`)
    return found
  }

  read(name: string): TagValue {
    return this.entry(name).value
  }

  write(name: string, value: TagValue): void {
    this.entry(name).value = value
  }

  readBool(name: string): boolean {
    return this.read(name) === true
  }

  writeFromBundle(name: string, value: TagValue): void {
    this.entry(name).value = value
  }

  markWritten(name: string, writer: string): void {
    this.entry(name).lastWriter = writer
  }

  values(): Record<string, TagValue> {
    const out: Record<string, TagValue> = {}
    for (const entry of this.entries.values()) out[entry.decl.name] = entry.value
    return out
  }

  writers(): Record<string, string | null> {
    const out: Record<string, string | null> = {}
    for (const entry of this.entries.values()) out[entry.decl.name] = entry.lastWriter
    return out
  }

  reset(): void {
    for (const entry of this.entries.values()) {
      entry.value = entry.decl.type === 'BOOL' ? false : 0
      entry.lastWriter = null
    }
  }
}

function keyOf(name: string): string {
  return name.toUpperCase()
}
