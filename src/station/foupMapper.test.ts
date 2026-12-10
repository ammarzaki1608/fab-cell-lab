import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import { efemCell } from './cells/efem'
import { withFoup } from './cells/foup'
import type { CellConfig } from './types'

/**
 * The mapping sensor. A learner's Program can only be right about a carrier if
 * this sensor tells the truth, so the sensor gets tests of its own: it must
 * sweep every slot exactly as the door passes it, and it must say nothing while
 * it cannot see.
 */
const cell = efemCell

/** Docked and opening: the state a mapper is allowed to speak in. */
function dockAndOpen(station: ReturnType<typeof createStation>): void {
  station.setInput('DockCmd', true)
  station.step(200) // 2 s: the dock plate is 1200 ms and the door is 800 ms
  station.setInput('DoorOpenCmd', true)
}

const swept = (station: ReturnType<typeof createStation>): number[] => {
  const seen = new Set<number>()
  for (let index = 0; index < 400; index += 1) {
    station.step(1)
    seen.add(Number(station.read('MapSlot')))
  }
  return [...seen].sort((left, right) => left - right)
}

describe('The FOUP mapping sensor', () => {
  it('says nothing while a carrier is not docked', () => {
    const station = createStation(cell)
    station.setInput('DoorOpenCmd', true)
    station.step(100)
    expect(station.read('MapSlot')).toBe(0)
    expect(station.read('MapWafer')).toBe(false)
    expect(station.read('MapSweepDone')).toBe(false)
  })

  it('says nothing while the door is shut, because it cannot see', () => {
    const station = createStation(cell)
    station.setInput('DockCmd', true)
    station.step(200)
    expect(station.read('MapSlot')).toBe(0)
    expect(station.read('MapSweepDone')).toBe(false)
  })

  it('sweeps slots 1 to 25 and skips none, because a skipped slot is an unmapped wafer', () => {
    const station = createStation(cell)
    dockAndOpen(station)
    expect(swept(station)).toEqual(Array.from({ length: 25 }, (_, index) => index + 1))
  })

  it('reports a wafer only at the slots that hold one', () => {
    const station = createStation(withFoup(cell, { slots: [1, 7, 25] }))
    dockAndOpen(station)
    const withWafer: number[] = []
    for (let index = 0; index < 400; index += 1) {
      station.step(1)
      if (station.read('MapWafer') === true) withWafer.push(Number(station.read('MapSlot')))
    }
    expect([...new Set(withWafer)].sort((left, right) => left - right)).toEqual([1, 7, 25])
  })

  it('flags a cross-slotted wafer once, at the slot it starts in', () => {
    const station = createStation(withFoup(cell, { slots: [1, 2, 13, 14, 15], skewed: 13 }))
    dockAndOpen(station)
    const skewedAt: number[] = []
    for (let index = 0; index < 400; index += 1) {
      station.step(1)
      if (station.read('MapSkewed') === true) skewedAt.push(Number(station.read('MapSlot')))
    }
    expect([...new Set(skewedAt)]).toEqual([13])
  })

  it('says the sweep is done only once the door is fully open', () => {
    const station = createStation(cell)
    dockAndOpen(station)
    let doneAtSlot = 0
    for (let index = 0; index < 400; index += 1) {
      station.step(1)
      if (station.read('MapSweepDone') === true && doneAtSlot === 0) doneAtSlot = Number(station.read('MapSlot'))
    }
    expect(doneAtSlot).toBe(25)
  })

  it('winds back to silence when the door closes, so the next carrier is mapped afresh', () => {
    const station = createStation(cell)
    dockAndOpen(station)
    station.step(200)
    expect(station.read('MapSweepDone')).toBe(true)
    station.setInput('DoorOpenCmd', false)
    station.step(200)
    expect(station.read('MapSlot')).toBe(0)
    expect(station.read('MapSweepDone')).toBe(false)
  })
})

describe('withFoup', () => {
  it('replaces the FOUP contents without touching anything else in the Cell', () => {
    const changed: CellConfig = withFoup(efemCell, { slots: [4], skewed: null })
    const mapper = (configuration: CellConfig) =>
      configuration.mechanisms.find((mechanism) => (mechanism as { kind: string }).kind === 'foupMapper')
    expect(mapper(efemCell)).not.toEqual(mapper(changed))
    expect(changed.tags).toBe(efemCell.tags)
    expect(changed.scanPeriodMs).toBe(efemCell.scanPeriodMs)
  })
})
