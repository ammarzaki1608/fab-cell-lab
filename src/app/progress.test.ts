import { describe, expect, it } from 'vitest'
import { lab1, SANDBOX } from '../station'
import { loadProgress, saveProgress, type LabProgress, type ProgressStore } from './progress'

const progressFor = (over: Partial<LabProgress> = {}): LabProgress => ({
  source: 'x',
  passed: [],
  ladder: null,
  mode: 'st',
  ...over,
})

const fakeStore = (): ProgressStore & { readonly map: Map<string, string> } => {
  const map = new Map<string, string>()
  return { map, get: (key) => map.get(key) ?? null, set: (key, value) => void map.set(key, value) }
}

describe('Lab progress in localStorage', () => {
  it('starts a new learner on the starting Program with nothing passed', () => {
    const progress = loadProgress(fakeStore(), lab1)
    expect(progress.source).toBe(lab1.starting)
    expect(progress.passed).toEqual([])
    expect(progress.ladder).toEqual(lab1.ladder?.starting)
    expect(progress.mode).toBe('st')
  })

  it('keeps the Program and the passed Cases across a reload', () => {
    const store = fakeStore()
    saveProgress(store, lab1, progressFor({ source: 'DoorOpenCmd := TRUE;', passed: ['opens-when-safe'] }))

    const restored = loadProgress(store, lab1)
    expect(restored.source).toBe('DoorOpenCmd := TRUE;')
    expect(restored.passed).toEqual(['opens-when-safe'])
  })

  it('falls back to the starting Program when storage holds junk', () => {
    const store = fakeStore()
    store.set(`fab-cell-lab:${lab1.id}`, 'not json at all')
    expect(loadProgress(store, lab1).source).toBe(lab1.starting)

    store.set(`fab-cell-lab:${lab1.id}`, JSON.stringify({ source: 42, passed: 'yes' }))
    const progress = loadProgress(store, lab1)
    expect(progress.source).toBe(lab1.starting)
    expect(progress.passed).toEqual([])
    expect(progress.ladder).toEqual(lab1.ladder?.starting)
    expect(progress.mode).toBe('st')
  })

  it('drops passed ids that are not strings', () => {
    const store = fakeStore()
    store.set(`fab-cell-lab:${lab1.id}`, JSON.stringify({ source: 'x', passed: ['a', 7, null] }))
    expect(loadProgress(store, lab1).passed).toEqual(['a'])
  })

  it('keys each Lab separately', () => {
    const store = fakeStore()
    saveProgress(store, lab1, progressFor({ source: 'A := 1;', passed: [] }))
    const other = { ...lab1, id: 'another-lab' }
    expect(loadProgress(store, other).source).toBe(other.starting)
  })

  it('keeps the rungs and the editor the learner was in', () => {
    const store = fakeStore()
    const rungs = { rungs: [{ id: 'half-built', comment: 'wip', elements: [] }] }
    saveProgress(store, lab1, progressFor({ ladder: rungs, mode: 'ladder' }))

    const restored = loadProgress(store, lab1)
    expect(restored.ladder).toEqual(rungs)
    expect(restored.mode).toBe('ladder')
  })

  it('falls back to the starting rungs when the stored ladder is malformed', () => {
    const store = fakeStore()
    store.set(`fab-cell-lab:${lab1.id}`, JSON.stringify({ source: 'x', passed: [], ladder: { rungs: [{ id: 4 }] }, mode: 'ladder' }))
    expect(loadProgress(store, lab1).ladder).toEqual(lab1.ladder?.starting)
  })

  it('refuses a ladder for a Lab that has none, however it got into storage', () => {
    const store = fakeStore()
    const other = { ...lab1, id: 'another-lab', ladder: undefined }
    store.set('fab-cell-lab:another-lab', JSON.stringify({ source: 'x', passed: [], ladder: { rungs: [] }, mode: 'ladder' }))
    const restored = loadProgress(store, other)
    expect(restored.ladder).toBeNull()
    expect(restored.mode).toBe('st')
  })
})

describe('the Sandbox keeps to itself', () => {
  it('writes its Program under its own key and leaves every Lab alone', () => {
    const store = fakeStore()
    saveProgress(store, SANDBOX, progressFor({ source: 'DoorOpenCmd := TRUE;' }))

    expect([...store.map.keys()]).toEqual([`fab-cell-lab:${SANDBOX.id}`])
    expect(loadProgress(store, lab1).source).toBe(lab1.starting)
    expect(loadProgress(store, lab1).passed).toEqual([])
  })

  it('a Sandbox with no passed Cases stays a Sandbox with no passed Cases', () => {
    const store = fakeStore()
    saveProgress(store, SANDBOX, progressFor({ source: 'x', passed: ['not-a-real-case'] }))
    expect(loadProgress(store, SANDBOX).passed).toEqual(['not-a-real-case'])
    expect(loadProgress(store, lab1).passed).toEqual([])
  })

  it('refuses a ladder document for the Sandbox, which has no ladder', () => {
    const store = fakeStore()
    store.set('fab-cell-lab:sandbox', JSON.stringify({ source: 'x', passed: [], ladder: { rungs: [] }, mode: 'ladder' }))
    const progress = loadProgress(store, SANDBOX)
    expect(progress.ladder).toBeNull()
    expect(progress.mode).toBe('st')
  })
})
