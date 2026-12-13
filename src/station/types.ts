export type ScalarType = 'BOOL' | 'INT' | 'DINT' | 'REAL' | 'TIME'
/** Standard function blocks the engine knows, IEC 61131-3 part 2 style. */
export type FbType =
  | 'TON'
  | 'TOF'
  | 'TP'
  | 'R_TRIG'
  | 'F_TRIG'
  | 'CTU'
  | 'CTD'
  | 'SR'
  | 'RS'
  | 'PID'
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
  /**
   * The named values of an enumerated INT Tag, in declaration order: the first
   * name is 0, the second is 1, and so on.
   *
   * IEC 61131-3 declares the enumeration as its own type (`TYPE E_State :
   * (Idle, Busy); END_TYPE`) and reaches the members through it (`E_State.Idle`).
   * This engine has no user-defined types yet, so the members are global names
   * that the checker resolves to their number — the effect is the same, and a
   * Program compares state names instead of magic numbers. Two consequences:
   * member names must be unique across the whole Tag Table, and no Tag may be
   * called by one.
   */
  readonly enum?: readonly string[]
  /** The value the field signal holds before anything drives it. Real I/O
      has a defined start state, and a Lab step must not have to guess it. */
  readonly initial?: TagValue
  /**
   * Hidden from the Program: the simulator's own record of what the process
   * actually did, where the lesson is the measurement rather than the logic.
   *
   * A PLC does not get the pressure. It gets a 4–20 mA signal from the gauge and
   * has to turn it into engineering units itself, which is the whole point of
   * Lab 7. So the true pressure exists — the gauge, the Test Cases and the
   * renderer need it — but a Program that names it is refused by the checker.
   */
  readonly hidden?: boolean
  /** What the checker says when a Program reaches for a hidden Tag. */
  readonly hiddenNote?: string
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
