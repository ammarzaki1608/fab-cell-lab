import type {
  CellConfig,
  Diagnostic,
  LoadResult,
  LoadedProgram,
  ScanSnapshot,
  StationFault,
  TagSnapshotValue,
  TagValue,
} from './types'
import { parse, ParseError } from './lang/parser'
import { check, CheckError, type CheckedProgram } from './lang/check'
import { TagTable } from './tagTable'
import { execute, RuntimeFault } from './execute'
import { createFbState, type FbState } from './lang/fb'
import type { Mechanism, MechanismIo, PlantFault } from './mechanisms/types'
import { createMechanism } from './mechanisms/registry'
import type { MechanismConfig } from './mechanisms/types'
import { foupOf, withFoup, type FoupContent } from './cells/foup'

export interface Station {
  load(source: string): LoadResult
  setInput(name: string, value: TagValue): void
  force(name: string, value: TagValue): void
  release(name: string): void
  forcedTags(): readonly string[]
  read(name: string): TagSnapshotValue
  step(scans?: number): void
  advanceByMs(ms: number): void
  simTimeMs(): number
  scanCount(): number
  snapshot(): ScanSnapshot
  history(): readonly ScanSnapshot[]
  inspect(scan: number): ScanSnapshot | null
  fault(): StationFault | null
  clearFault(): void
  reset(): void
  /**
   * Swap what is inside the carrier. Only a Lab or a Test Case does this: a
   * Program has no way to know, which is the reason the mapping sensor exists.
   */
  useFoup(content: FoupContent | null): void
  /** What the carrier in the port holds. The renderer draws this; a Program cannot read it. */
  foup(): FoupContent | null
  /**
   * Put a fault of the plant into the Cell: a sensor that lies, a valve that is
   * slow, a chamber that leaks. Deterministic on Sim Time — the fault applies
   * from the next 1 ms substep and lasts until it is repaired or the Station is
   * reset, so the same injection at the same Sim Time always gives the same run.
   *
   * Not the Program's fault and not the Program's business: a fault is injected
   * by a Test Case or an operator, and control logic only ever sees its
   * consequences through Tags.
   */
  inject(fault: PlantFault): void
  /** Take an injected fault out: the sensor was replaced, the valve serviced. */
  repair(tag: string): void
  /** The faults in force, one per Tag at most. */
  injections(): readonly PlantFault[]
}

/**
 * Parse and type-check a Program without running it. The editor uses this for
 * inline diagnostics, so what the learner sees while typing is exactly what the
 * Station will accept.
 */
export function compileProgram(
  source: string,
  tags: readonly import('./types').TagDecl[],
): { readonly ok: true; readonly program: LoadedProgram } | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] } {
  try {
    const checked = check(parse(source), tags)
    if (checked.statementCount === 0) {
      return {
        ok: false,
        diagnostics: [{ line: 1, column: 1, length: 1, message: 'The program has no statements to run.' }],
      }
    }
    return { ok: true, program: { statementCount: checked.statementCount } }
  } catch (error) {
    if (error instanceof ParseError) return { ok: false, diagnostics: error.diagnostics }
    if (error instanceof CheckError) return { ok: false, diagnostics: error.diagnostics }
    throw error
  }
}

function buildInstances(program: CheckedProgram): {
  instances: Map<string, FbState>
  instanceNames: Map<string, string>
} {
  return {
    instances: new Map(
      program.instances.map((declaration) => [declaration.name.toUpperCase(), createFbState(declaration.fbType)]),
    ),
    instanceNames: new Map(program.instances.map((declaration) => [declaration.name.toUpperCase(), declaration.name])),
  }
}

export function createStation(cell: CellConfig): Station {
  const tags = new TagTable(cell.tags)
  // Mechanisms are replaceable, because a Test Case may hand the Cell a different
  // carrier between runs. Nothing else about the Cell changes.
  let mechanisms: readonly Mechanism[] = []
  /** Each Mechanism with the io it is stepped through: the stuck-sensor hook. */
  let mechanismIos: MechanismIo[] = []
  /** Faults of the plant, injected from outside: never written by a Program. */
  let injections: readonly PlantFault[] = []
  /** The carrier inside the port. Starts as whatever the Cell declares. */
  let currentFoup: FoupContent | null = foupOf(cell)
  let program: CheckedProgram | null = null
  let faultState: StationFault | null = null
  let instances = new Map<string, FbState>()
  let instanceNames = new Map<string, string>()
  let simTimeMs = 0
  let scans = 0
  let nextScanAtMs = cell.scanPeriodMs
  const historyCapacity = cell.historyCapacity ?? 1000
  const history: ScanSnapshot[] = []

  const io = {
    read: (name: string) => {
      try {
        const value = tags.read(name)
        return typeof value === 'boolean' || typeof value === 'number' ? value : undefined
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

  /**
   * A sensor fault is applied where every sensor is written, so it needs no
   * cooperation from the Mechanism that owns it: the machine keeps moving and
   * the switch keeps lying. That is what a stuck sensor is.
   */
  const ioFor = (): MechanismIo => ({
    read: io.read,
    write: (name: string, value: TagValue) => {
      const stuck = injections.find((fault) => fault.kind === 'stuck-sensor' && fault.tag === name)
      io.write(name, stuck !== undefined && stuck.kind === 'stuck-sensor' ? stuck.value : value)
    },
  })

  /** Rebuild the Mechanisms, their io, and hand each the faults it owns. */
  const buildMechanisms = (configs: readonly MechanismConfig[]): void => {
    mechanisms = configs.map((config) => createMechanism(config))
    mechanismIos = mechanisms.map(() => ioFor())
    publishInjections()
  }

  /** Hand every Mechanism the faults that name one of its Tags. */
  const publishInjections = (): void => {
    for (const mechanism of mechanisms) {
      if (!mechanism.inject) continue
      const owned = new Set(mechanism.tags ?? [])
      mechanism.inject(injections.filter((fault) => owned.has(fault.tag)))
    }
  }

  /** Check a fault is about something this Cell has, before it does nothing. */
  const ownerOf = (tag: string): Mechanism | undefined =>
    mechanisms.find((mechanism) => mechanism.tags?.includes(tag) === true)

  buildMechanisms(cell.mechanisms as readonly MechanismConfig[])

  const instanceView = (): Record<string, Record<string, TagValue>> => {
    const out: Record<string, Record<string, TagValue>> = {}
    for (const [key, state] of instances) {
      out[instanceNames.get(key) ?? key] = { ...state.values }
    }
    return out
  }

  const record = () => {
    history.push({
      scan: scans,
      simTimeMs,
      values: tags.values(),
      lastWriter: tags.writers(),
      instances: instanceView(),
    })
    if (history.length > historyCapacity) history.splice(0, history.length - historyCapacity)
  }

  const runScan = () => {
    if (!program) {
      scans += 1
      nextScanAtMs += cell.scanPeriodMs
      record()
      return
    }
    try {
      execute(program, tags, { deltaMs: cell.scanPeriodMs, instances })
    } catch (error) {
      if (error instanceof RuntimeFault) {
        faultState = { scan: scans, simTimeMs, line: error.line, message: error.message }
        record()
        return
      }
      throw error
    }
    scans += 1
    nextScanAtMs += cell.scanPeriodMs
    record()
  }

  const tick = () => {
    // A faulted Station holds still: Sim Time, Scans and Mechanisms all stop so
    // the learner can read what happened instead of chasing a moving picture.
    if (faultState) return
    simTimeMs += cell.substepMs
    if (simTimeMs >= nextScanAtMs) runScan()
    for (let index = 0; index < mechanisms.length; index += 1) {
      mechanisms[index]!.step(cell.substepMs, mechanismIos[index]!)
    }
  }

  return {
    load(source: string): LoadResult {
      const result = compileProgram(source, cell.tags)
      if (!result.ok) return result
      program = check(parse(source), cell.tags)
      const rebuilt = buildInstances(program)
      instances = rebuilt.instances
      instanceNames = rebuilt.instanceNames
      faultState = null
      return result
    },
    setInput(name: string, value: TagValue) {
      tags.write(name, value)
    },
    force(name: string, value: TagValue) {
      const entry = tags.entry(name)
      if (entry.decl.direction === 'output') {
        throw new Error(`'${entry.decl.name}' is an output written by the Program; only input Tags can be forced.`)
      }
      tags.force(name, value)
    },
    release(name: string) {
      tags.release(name)
    },
    forcedTags: () => tags.forcedTags(),
    read(name: string): TagSnapshotValue {
      return tags.read(name)
    },
    fault: () => faultState,
    clearFault() {
      faultState = null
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
      return {
        scan: scans,
        simTimeMs,
        values: tags.values(),
        lastWriter: tags.writers(),
        instances: instanceView(),
      }
    },
    history: () => history,
    inspect(scan: number): ScanSnapshot | null {
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i]!.scan === scan) return history[i]!
      }
      return null
    },
    foup() {
      return currentFoup
    },
    useFoup(content: FoupContent | null) {
      currentFoup = content
      // A fault belongs to the machine, not to the carrier: the new Mechanisms
      // are told about the ones still in force.
      buildMechanisms(withFoup(cell, content).mechanisms as readonly MechanismConfig[])
      for (const mechanism of mechanisms) mechanism.reset()
    },
    inject(fault: PlantFault) {
      if (ownerOf(fault.tag) === undefined) {
        throw new Error(`No Mechanism owns '${fault.tag}', so there is nothing to fault.`)
      }
      if (fault.kind === 'slow-valve' && !(fault.factor > 0)) {
        throw new Error(`A slow valve needs a factor above 0; got ${fault.factor}.`)
      }
      if (fault.kind === 'vacuum-leak' && !(fault.sccm > 0)) {
        throw new Error(`A vacuum leak needs a leak rate above 0; got ${fault.sccm}.`)
      }
      injections = [...injections.filter((existing) => existing.tag !== fault.tag), fault]
      publishInjections()
    },
    repair(tag: string) {
      injections = injections.filter((fault) => fault.tag !== tag)
      publishInjections()
    },
    injections: () => injections,
    reset() {
      // Reset re-zeroes the Station but keeps the loaded Program, so a learner
      // can watch the same Program run again from the first Scan.
      faultState = null
      simTimeMs = 0
      scans = 0
      nextScanAtMs = cell.scanPeriodMs
      tags.reset()
      injections = []
      publishInjections()
      history.length = 0
      if (program) {
        const rebuilt = buildInstances(program)
        instances = rebuilt.instances
        instanceNames = rebuilt.instanceNames
      }
      for (const mechanism of mechanisms) mechanism.reset()
    },
  }
}
