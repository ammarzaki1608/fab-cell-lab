import type { Lab } from '../station'

export interface ProgressStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

export interface LabProgress {
  readonly source: string
  /** Ids of the Test Cases this learner has already passed. */
  readonly passed: readonly string[]
}

const keyFor = (lab: Lab): string => `fab-cell-lab:${lab.id}`

/**
 * Progress lives in one JSON blob per Lab. Reading is defensive: a learner who
 * clears storage, or a future version with a different shape, gets the starting
 * Program rather than a crash.
 */
export function loadProgress(store: ProgressStore, lab: Lab): LabProgress {
  const raw = store.get(keyFor(lab))
  if (raw === null) return { source: lab.starting, passed: [] }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { source: lab.starting, passed: [] }
    const source = 'source' in parsed && typeof parsed.source === 'string' ? parsed.source : lab.starting
    const passed =
      'passed' in parsed && Array.isArray(parsed.passed)
        ? parsed.passed.filter((id): id is string => typeof id === 'string')
        : []
    return { source, passed }
  } catch {
    return { source: lab.starting, passed: [] }
  }
}

export function saveProgress(store: ProgressStore, lab: Lab, progress: LabProgress): void {
  store.set(keyFor(lab), JSON.stringify({ source: progress.source, passed: progress.passed }))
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
