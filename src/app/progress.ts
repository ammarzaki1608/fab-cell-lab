import { isLadderDocument, type Lab, type LadderDocument } from '../station'

export interface ProgressStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

/** Which editor the learner last had open for this Lab. */
export type EditorMode = 'st' | 'ladder'

export interface LabProgress {
  /** The Structured Text Program, whether or not the learner is looking at the ladder. */
  readonly source: string
  /** Ids of the Test Cases this learner has already passed. */
  readonly passed: readonly string[]
  /** The ladder Program, for a Lab that has one, and null for a Lab whose logic is not a rung. */
  readonly ladder: LadderDocument | null
  readonly mode: EditorMode
}

const keyFor = (lab: Lab): string => `fab-cell-lab:${lab.id}`

/**
 * Progress lives in one JSON blob per Lab. Reading is defensive: a learner who
 * clears storage, or a future version with a different shape, gets the starting
 * Program rather than a crash.
 */
const fresh = (lab: Lab): LabProgress => ({
  source: lab.starting,
  passed: [],
  ladder: lab.ladder?.starting ?? null,
  mode: 'st',
})

export function loadProgress(store: ProgressStore, lab: Lab): LabProgress {
  const raw = store.get(keyFor(lab))
  if (raw === null) return fresh(lab)

  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return fresh(lab)
    const source = 'source' in parsed && typeof parsed.source === 'string' ? parsed.source : lab.starting
    const passed =
      'passed' in parsed && Array.isArray(parsed.passed)
        ? parsed.passed.filter((id): id is string => typeof id === 'string')
        : []
    // A ladder document is untrusted input from storage: a malformed one costs
    // the learner their rungs, not the page. A Lab with no ladder keeps none.
    const stored = 'ladder' in parsed ? parsed.ladder : null
    const ladder = lab.ladder === undefined ? null : isLadderDocument(stored) ? stored : lab.ladder.starting
    const mode: EditorMode = 'mode' in parsed && parsed.mode === 'ladder' && lab.ladder !== undefined ? 'ladder' : 'st'
    return { source, passed, ladder, mode }
  } catch {
    return fresh(lab)
  }
}

export function saveProgress(store: ProgressStore, lab: Lab, progress: LabProgress): void {
  store.set(
    keyFor(lab),
    JSON.stringify({ source: progress.source, passed: progress.passed, ladder: progress.ladder, mode: progress.mode }),
  )
}

/** The real browser store, or a no-op when storage is blocked (private mode). */
export function browserStore(): ProgressStore {
  try {
    const probe = '__fab_cell_lab__'
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return {
      get: (key) => window.localStorage.getItem(key),
      set: (key, value) => window.localStorage.setItem(key, value),
    }
  } catch {
    const memory = new Map<string, string>()
    return {
      get: (key) => memory.get(key) ?? null,
      set: (key, value) => void memory.set(key, value),
    }
  }
}
