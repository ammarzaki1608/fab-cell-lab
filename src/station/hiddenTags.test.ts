import { describe, expect, it } from 'vitest'
import { compileProgram, createStation } from './station'
import { efemCell } from './cells/efem'

/**
 * `ChamberPressure` is the simulator's own record of the pressure. It exists so
 * the Grader and the replay can see what the plant is doing; it is not a signal.
 * If a Program could read it, `scales-the-gauge` would be a Case about copying a
 * number, and the whole point of the Lab — that a PLC infers the process through
 * a card and a scale — would be optional.
 */
describe('hidden Tags', () => {
  it('cannot be read by a Program, and the refusal says why', () => {
    const result = compileProgram('PressureMbar := ChamberPressure;', efemCell.tags)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.diagnostics[0]!.message).toMatch(/hidden/)
    expect(result.diagnostics[0]!.message).toMatch(/PressureRaw/)
  })

  it('cannot be read by a running Station either, only by the simulator', () => {
    const station = createStation(efemCell)
    const loaded = station.load('PressureMbar := ChamberPressure;')
    expect(loaded.ok).toBe(false)
    // The mechanism still publishes it: the tag is hidden from the Program, not
    // from the machine.
    station.step(1)
    expect(typeof station.read('ChamberPressure')).toBe('number')
  })

  it('still lets a Program read every visible Tag', () => {
    const visible = efemCell.tags.filter((tag) => tag.hidden !== true)
    expect(visible.length).toBe(efemCell.tags.length - 1)
    expect(compileProgram('PressureMbar := 1.0;', efemCell.tags).ok).toBe(true)
  })
})
