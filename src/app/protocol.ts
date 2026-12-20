import type { Diagnostic, FoupContent, LabStep, PlantFault, ScanSnapshot, StationFault, TagValue } from '../station'

export type ClientMessage =
  | { readonly type: 'load'; readonly source: string }
  | { readonly type: 'run'; readonly running: boolean }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'step'; readonly count: number }
  | { readonly type: 'setInput'; readonly name: string; readonly value: TagValue }
  | { readonly type: 'force'; readonly name: string; readonly value: TagValue | null }
  | { readonly type: 'inspect'; readonly scan: number }
  | { readonly type: 'reset' }
  /** Break the plant by hand: a sensor that lies, a valve that drags, a leak. */
  | { readonly type: 'inject'; readonly fault: PlantFault }
  /** Put the machine back together: the fault that names this Tag is gone. */
  | { readonly type: 'repair'; readonly tag: string }
  /** Re-run one graded Test Case in the visible Cell, slowly. */
  | {
      readonly type: 'replay'
      readonly caseTitle: string
      readonly steps: readonly LabStep[]
      readonly foup?: FoupContent | null
      /** How much slower than real Sim Time to play it. Defaults to a quarter. */
      readonly speed?: number
    }

export interface ReplayStatus {
  readonly caseTitle: string
  readonly step: number
  readonly total: number
  /** What the Case expected at this point, so the learner can read along. */
  readonly label: string | null
  /** Set when the replay stopped because the Cell disagreed with the Case. */
  readonly stuck: boolean
}

export type WorkerMessage =
  | {
      readonly type: 'state'
      readonly snapshot: ScanSnapshot
      readonly running: boolean
      readonly speed: number
      readonly forced: readonly string[]
      readonly firstScan: number
      readonly lastScan: number
      readonly fault: StationFault | null
      /** Faults of the plant in force, one per Tag at most. */
      readonly injections: readonly PlantFault[]
      readonly replay: ReplayStatus | null
      /** What the carrier in the port holds, so the Cell can draw the wafers. */
      readonly foup: FoupContent | null
    }
  | { readonly type: 'inspected'; readonly snapshot: ScanSnapshot | null }
  | { readonly type: 'loaded'; readonly ok: true; readonly statementCount: number }
  | { readonly type: 'loaded'; readonly ok: false; readonly diagnostics: readonly Diagnostic[] }
