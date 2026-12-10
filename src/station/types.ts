export type ScalarType = 'BOOL' | 'INT' | 'DINT' | 'REAL' | 'TIME'
/** Standard function blocks the engine knows, IEC 61131-3 part 2 style. */
export type FbType = 'TON' | 'TOF' | 'TP' | 'R_TRIG' | 'F_TRIG' | 'CTU' | 'CTD' | 'SR' | 'RS'
export type TagType = ScalarType
export type TagDirection = 'input' | 'output' | 'memory'
export type TagValue = boolean | number
/** An array is one Tag, so a Snapshot may hold a list. */
export type TagSnapshotValue = TagValue | readonly TagValue[]

export interface TagDecl {
  readonly name: string
  readonly type: TagType
  readonly direction: TagDirection
  /** When set, the Tag is a one-dimensional array with this many elements. */
  readonly arrayLength?: number
  /**
   * The first legal index, in the IEC sense of `ARRAY[1..25] OF BOOL`. Omitted
   * means 0, which is what a plain array Tag has always been here.
   */
  readonly arrayFrom?: number
  /** The value the field signal holds before anything drives it. Real I/O
      has a defined start state, and a Lab step must not have to guess it. */
  readonly initial?: TagValue
}

export interface CellConfig {
  readonly name: string
  readonly tags: readonly TagDecl[]
  readonly mechanisms: readonly unknown[]
  readonly scanPeriodMs: number
  readonly substepMs: number
  readonly historyCapacity?: number
}

export interface Diagnostic {
  readonly line: number
  readonly column: number
  readonly length: number
  readonly message: string
}

export type LoadResult =
  | { readonly ok: true; readonly program: LoadedProgram }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] }

export interface LoadedProgram {
  readonly statementCount: number
}

/** A fault at run time: the Program did something the Station refuses to continue. */
export interface StationFault {
  readonly scan: number
  readonly simTimeMs: number
  readonly line: number | null
  readonly message: string
}

export interface ScanSnapshot {
  readonly scan: number
  readonly simTimeMs: number
  readonly values: Readonly<Record<string, TagSnapshotValue>>
  readonly lastWriter: Readonly<Record<string, string | null>>
  /** Function block instances, by instance name, then by member name. */
  readonly instances: Readonly<Record<string, Readonly<Record<string, TagValue>>>>
}
