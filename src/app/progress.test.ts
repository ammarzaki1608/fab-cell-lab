import { describe, expect, it } from 'vitest'
import { lab1 } from '../station'
import { loadProgress, saveProgress, type ProgressStore } from './progress'

const fakeStore = (): ProgressStore & { readonly map: Map<string, string> } => {
  const map = new Map<string, string>()
  return { map, get: (key) => map.get(key) ?? null, set: (key, value) => void map.set(key, value) }
}

describe('Lab progress in localStorage', () => {
  it('starts a new learner on the starting Program with nothing passed', () => {
    const progress = loadProgress(fakeStore(), lab1)
    expect(progress.source).toBe(lab1.starting)
    expect(progress.passed).toEqual([])
  })

  it('keeps the Program and the passed Cases across a reload', () => {
    const store = fakeStore()
    saveProgress(store, lab1, { source: 'DoorOpenCmd := TRUE;', passed: ['opens-when-safe'] })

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
  })

  it('drops passed ids that are not strings', () => {
    const store = fakeStore()
    store.set(`fab-cell-lab:${lab1.id}`, JSON.stringify({ source: 'x', passed: ['a', 7, null] }))
    expect(loadProgress(store, lab1).passed).toEqual(['a'])
  })

  it('keys each Lab separately', () => {
    const store = fakeStore()
    saveProgress(store, lab1, { source: 'A := 1;', passed: [] })
    const other = { ...lab1, id: 'another-lab' }
    expect(loadProgress(store, other).source).toBe(other.starting)
  })
})
