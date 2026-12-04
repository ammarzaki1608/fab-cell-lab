import type { CellConfig, Diagnostic, LoadResult, ScanSnapshot, TagValue } from './types'
import { parse, ParseError } from './lang/parser'
import { check, CheckError, type CheckedProgram } from './lang/check'
import { TagTable } from './tagTable'
import { execute } from './execute'
import type { Mechanism } from './mechanisms/types'
import { createMechanism } from './mechanisms/registry'
import type { MechanismConfig } from './mechanisms/types'

export interface Station {
  load(source: string): LoadResult
  setInput(name: string, value: TagValue): void
  read(name: string): TagValue
  step(scans?: number): void
  advanceByMs(ms: number): void
  simTimeMs(): number
  scanCount(): number
  snapshot(): ScanSnapshot
  reset(): void
}

export function createStation(cell: CellConfig): Station {
  const tags = new TagTable(cell.tags)
  const mechanisms: readonly Mechanism[] = cell.mechanisms.map((config) => createMechanism(config as MechanismConfig))
  let program: CheckedProgram | null = null
  let simTimeMs = 0
  let scans = 0
  let nextScanAtMs = cell.scanPeriodMs

  const io = {
    read: (name: string) => {
      try {
        return tags.read(name)
      } catch {
        return undefined
      }
    },
    write: (name: string, value: TagValue) => {
      try {
        tags.write(name, value)
      } catch {
        // A Mechanism may be configured for a Tag this Cell does not declare; ignore it.
      }
    },
  }

  const runScan = () => {
    if (program) execute(program, tags)
    scans += 1
    nextScanAtMs += cell.scanPeriodMs
  }

  const tick = () => {
    simTimeMs += cell.substepMs
    if (simTimeMs >= nextScanAtMs) runScan()
    for (const mechanism of mechanisms) mechanism.step(cell.substepMs, io)
  }

  return {
    load(source: string): LoadResult {
      try {
        const ast = parse(source)
        const checked = check(ast, cell.tags)
        if (checked.statements.length === 0) {
          const diagnostic: Diagnostic = { line: 1, column: 1, length: 1, message: 'The program has no statements to run.' }
          return { ok: false, diagnostics: [diagnostic] }
        }
        program = checked
        return { ok: true, program: { statementCount: checked.statements.length } }
      } catch (error) {
        if (error instanceof ParseError) return { ok: false, diagnostics: error.diagnostics }
        if (error instanceof CheckError) return { ok: false, diagnostics: error.diagnostics }
        throw error
      }
    },
    setInput(name: string, value: TagValue) {
      tags.write(name, value)
    },
    read(name: string): TagValue {
      return tags.read(name)
    },
    step(count = 1) {
      for (let i = 0; i < count; i += 1) {
        let guard = 0
        const target = scans + 1
        while (scans < target && guard < 1_000_000) {
          tick()
          guard += 1
        }
      }
    },
    advanceByMs(ms: number) {
      let remaining = Math.max(0, Math.round(ms))
      while (remaining > 0) {
        tick()
        remaining -= cell.substepMs
      }
    },
    simTimeMs: () => simTimeMs,
    scanCount: () => scans,
    snapshot(): ScanSnapshot {
      return { scan: scans, simTimeMs, values: tags.values(), lastWriter: tags.writers() }
    },
    reset() {
      program = null
      simTimeMs = 0
      scans = 0
      nextScanAtMs = cell.scanPeriodMs
      tags.reset()
      for (const mechanism of mechanisms) mechanism.reset()
    },
  }
}
