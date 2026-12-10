import { describe, expect, it } from 'vitest'
import { efemCell } from '../station'
import type { TagSnapshotValue } from '../station'
import { E10_MEANING, readMes, recipeSummary } from './mes'

/**
 * The MES panel is a host, and a host only ever sees Tags. These tests hold it to
 * that: everything it displays is derived from a Tag snapshot, and it says "I do
 * not know" when the Cell has no state to report.
 */

/** The Cell's own start state: every Tag at its declared initial value. */
const field = (overrides: Record<string, TagSnapshotValue> = {}): Record<string, TagSnapshotValue> => ({
  ...Object.fromEntries(
    efemCell.tags.map((tag) => [tag.name, tag.initial ?? (tag.type === 'BOOL' ? false : 0)]),
  ),
  ...overrides,
})

describe('MES: what the host can read', () => {
  it('names the state the tool reports, not its number', () => {
    const mes = readMes(efemCell.tags, field({ E10State: 5 }))
    expect(mes?.stateName).toBe('Productive')
    expect(mes?.tone).toBe('productive')
    expect(E10_MEANING.Productive).toContain('wafers')
  })

  it('says Unknown rather than guessing a number outside the enumeration', () => {
    const mes = readMes(efemCell.tags, field({ E10State: 42 }))
    expect(mes?.stateName).toBe('Unknown')
    expect(mes?.stateValue).toBe(42)
  })

  it('reports the setpoints of the loaded recipe', () => {
    const mes = readMes(efemCell.tags, field({ RecipeLoaded: 2, ProcessTime: 4000, WaferTarget: 13 }))
    expect(mes?.loadedRecipe).toBe(2)
    expect(recipeSummary(mes!).map((row) => row.value)).toEqual(['4.0 s', '13'])
  })

  it('shows why a lot would not start, in the host\u2019s words', () => {
    const mes = readMes(efemCell.tags, field({ WaferCount: 4, WaferTarget: 25, RecipeLoaded: 1 }))
    expect(mes?.blocking).toEqual([
      'no carrier-in command for this carrier',
      'the carrier is not ready (not mapped, or cross-slotted)',
      'the carrier holds 4 wafers and recipe 1 wants 25',
    ])
  })

  it('has nothing in the way once the carrier and the recipe agree', () => {
    const mes = readMes(
      efemCell.tags,
      field({ HostCarrierIn: true, CarrierReady: true, WaferCount: 25, WaferTarget: 25 }),
    )
    expect(mes?.blocking).toEqual([])
  })

  it('says a fault out loud instead of hiding it behind Standby', () => {
    const mes = readMes(efemCell.tags, field({ ES: true }))
    expect(mes?.blocking).toContain('the E-stop is latched')
  })

  it('does not exist for a Cell that reports no E10 state', () => {
    const older = efemCell.tags.filter((tag) => !['E10State', 'HostMode'].includes(tag.name))
    expect(readMes(older, field())).toBeNull()
  })
})
