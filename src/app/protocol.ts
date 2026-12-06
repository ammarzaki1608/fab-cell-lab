import type { Diagnostic, ScanSnapshot, StationFault, TagValue } from '../station'

export type ClientMessage =
  | { readonly type: 'load'; readonly source: string }
  | { readonly type: 'run'; readonly running: boolean }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'step'; readonly count: number }
  | { readonly type: 'setInput'; readonly name: string; readonly value: TagValue }
  | { readonly type: 'force'; readonly name: string; readonly value: TagValue | null }
  | { readonly type: 'inspect'; readonly scan: number }
  | { readonly type: 'reset' }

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
    }
  | { readonly type: 'inspected'; readonly snapshot: ScanSnapshot | null }
  | { readonly type: 'loaded'; readonly ok: true; readonly statementCount: number }
  | { readonly type: 'loaded'; readonly ok: false; readonly diagnostics: readonly Diagnostic[] }
