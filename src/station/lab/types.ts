import type { FoupContent } from '../cells/foup'
import type { LadderDocument } from '../ladder/types'
import type { PlantFault } from '../mechanisms/types'
import type { CellConfig, Diagnostic, TagSnapshotValue, TagValue } from '../types'

/**
 * What a Test Case can do to a Station. A step is data, so the same sequence can
 * be graded headlessly and replayed visually in the 3D Cell.
 */
export type LabStep =
  | { readonly kind: 'set'; readonly tag: string; readonly value: TagValue; readonly note?: string }
  | { readonly kind: 'advance'; readonly ms: number; readonly note?: string }
  /**
   * Advance until the Cell reaches this value, or fail the Case if it never
   * does. What a Case about motion needs: "wait until the wafer is gripped", not
   * "advance 400 ms and hope the machine is where the last run left it".
   */
  | {
      readonly kind: 'when'
      readonly tag: string
      readonly value: TagSnapshotValue
      readonly timeoutMs: number
      readonly note?: string
    }
  /** A different carrier: the OHT has taken this one away and brought another. */
  | { readonly kind: 'foup'; readonly content: FoupContent | null; readonly note?: string }
  /**
   * A fault of the plant, injected at this step: a sensor that lies, a valve
   * that is slow, a chamber that leaks. The Case is asking what the Program
   * does about it; the Program finds out through Tags like everything else.
   */
  | { readonly kind: 'inject'; readonly fault: PlantFault; readonly note?: string }
  /** The fault is gone: the sensor was replaced, the valve serviced. */
  | { readonly kind: 'repair'; readonly tag: string; readonly note?: string }
  | { readonly kind: 'check'; readonly label: string; readonly expect: Expectation }

export type Expectation =
  /**
   * The Tag must hold this value right now. With `index`, only that element of
   * an array Tag, addressed in the IEC numbering its declaration uses — so a
   * Case about slot 13 says `index: 13`, not 12.
   */
  | { readonly kind: 'equals'; readonly tag: string; readonly value: TagSnapshotValue; readonly index?: number }
  /** The Tag must reach this value within the window, or the Case fails. */
  | { readonly kind: 'becomes'; readonly tag: string; readonly value: TagValue; readonly withinMs: number }
  /** The Tag must hold this value for the whole window. */
  | { readonly kind: 'stays'; readonly tag: string; readonly value: TagValue; readonly forMs: number }
  /**
   * While `whileTag` holds `whileValue`, `tag` must never hold `value` — the
   * shape of an interlock, and the only check that can catch a Program which
   * does the right things in the wrong order.
   */
  /**
   * A numeric Tag must come within `tolerance` of `value` inside `withinMs`.
   * With `forMs`, it must then *stay* inside that band for that long: "reached"
   * and "settled" are different claims, and a loop that touches the setpoint on
   * its way past has not regulated anything.
   */
  | {
      readonly kind: 'approaches'
      readonly tag: string
      readonly value: number
      readonly tolerance: number
      readonly withinMs: number
      readonly forMs?: number
    }
  /**
   * A ceiling: for the whole window, `tag` must never rise above `limit`. The
   * shape of an overshoot check, and of a pressure alarm that must not go off.
   */
  | { readonly kind: 'max'; readonly tag: string; readonly limit: number; readonly forMs: number }
  | {
      readonly kind: 'neverWhile'
      readonly tag: string
      readonly value: TagValue
      readonly whileTag: string
      readonly whileValue: TagValue
      readonly forMs: number
    }

export interface LabCase {
  readonly id: string
  readonly title: string
  /** Shown with the result: what this Case is really teaching. */
  readonly teaches: string
  /** What is physically inside the carrier for this Case, when it matters. */
  readonly foup?: FoupContent
  readonly steps: readonly LabStep[]
}

/**
 * The ladder version of a Lab, for a Lab whose logic is a rung rather than a
 * sequence. Optional because ladder is a picture of a boolean equation, and most
 * of this course is a step machine: a `CASE` is not something a rung expresses.
 */
export interface LabLadder {
  readonly starting: LadderDocument
  readonly reference: LadderDocument
}

export interface Lab {
  readonly id: string
  readonly number: number
  readonly title: string
  readonly briefing: readonly string[]
  /** Tags the learner may read or write. Derived from the Cell, shown in the UI. */
  readonly allowedTags: readonly string[]
  /**
   * Whether the MES panel belongs on screen. Declared, not inferred: the panel is
   * the host, and a host is only a lesson once a Lab is about the host interface.
   */
  readonly mes?: boolean
  readonly cell: CellConfig
  readonly starting: string
  readonly reference: string
  readonly ladder?: LabLadder | undefined
  readonly cases: readonly LabCase[]
}

/** Everything a learner needs to find the bug: where, what, expected, actual. */
export interface LabFailure {
  readonly caseId: string
  readonly scan: number
  readonly simTimeMs: number
  readonly tag: string
  readonly expected: string
  readonly actual: string
  readonly message: string
}

export interface LabCaseResult {
  readonly id: string
  readonly title: string
  readonly passed: boolean
  readonly scans: number
  readonly failure: LabFailure | null
}

export interface LabGrade {
  readonly passed: boolean
  /** Set when the Program never ran: a Diagnostic, not a Test Case failure. */
  readonly diagnostics: readonly Diagnostic[] | null
  readonly cases: readonly LabCaseResult[]
  readonly firstFailure: LabFailure | null
}
