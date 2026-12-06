export type TagType = 'BOOL' | 'INT' | 'DINT' | 'REAL' | 'TIME'
export type TagDirection = 'input' | 'output' | 'memory'
export type TagValue = boolean | number

export interface TagDecl {
  readonly name: string
  readonly type: TagType
  readonly direction: TagDirection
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

export interface ScanSnapshot {
  readonly scan: number
  readonly simTimeMs: number
  readonly values: Readonly<Record<string, TagValue>>
  readonly lastWriter: Readonly<Record<string, string | null>>
}
