import { describe, expect, it } from 'vitest'
import { createStation } from '../station'
import { efemCell } from '../cells/efem'
import { lab7 } from './lab7'
import { gradeLab } from './grade'

/**
 * Lab 7: a real analog loop on a real plant.
 *
 * The grading tests are the point of this file. Each one is a named mistake — the
 * kind a person actually makes with analog I/O and a PID — and each must fail the
 * Case that teaches why it is a mistake. A Lab whose Cases cannot tell those
 * apart is a Lab that congratulates a Program for printing the right answer.
 */
interface Tuning {
  readonly scale?: 'mbar' | 'counts' | 'no-live-zero'
  readonly reverse?: boolean
  readonly kp?: number
  readonly ti?: number
  readonly skipPumpUp?: boolean
  readonly gasGuard?: boolean
  readonly latchFault?: boolean
}

function program(tuning: Tuning = {}): string {
  const scale = tuning.scale ?? 'mbar'
  const reverse = tuning.reverse ?? true
  const kp = tuning.kp ?? 60
  const ti = tuning.ti ?? 2
  const skipPumpUp = tuning.skipPumpUp ?? false
  const gasGuard = tuning.gasGuard ?? true
  const latchFault = tuning.latchFault ?? true

  return `VAR
  PressurePid : PID;
  PrepositionTimer : TON;
END_VAR

PressureMbar := ${
    scale === 'mbar'
      ? '(REAL(PressureRaw) - 5530.0) * 10.0 / 22118.0'
      : scale === 'no-live-zero'
        ? 'REAL(PressureRaw) * 10.0 / 27648.0'
        : 'REAL(PressureRaw)'
  };
PumpCmd := FALSE;
GasOn := FALSE;
ThrottleCmd := 100.0;
${latchFault ? 'IF PumpFault THEN ProcessFault := TRUE; END_IF;' : ''}
${latchFault ? 'IF ProcessFault THEN ProcessStep := 180; END_IF;' : ''}

CASE ProcessStep OF
  0:
    IF ProcessStart THEN
      ProcessStep := ${skipPumpUp ? '20' : '5'};
    END_IF;
  5:
    PumpCmd := TRUE;
    IF PumpReady THEN
      ProcessStep := 10;
    END_IF;
  10:
    PumpCmd := TRUE;
    IF PressureMbar < 0.2 THEN
      ProcessStep := 20;
    END_IF;
  20:
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := ${kp}.0, TI := ${ti}.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := TRUE, MAN_OUT := 60.0, REV := ${reverse ? 'TRUE' : 'FALSE'});
    ThrottleCmd := PressurePid.OUT;
    PrepositionTimer(IN := TRUE, PT := T#1500ms);
    IF PrepositionTimer.Q THEN
      ProcessStep := 30;
    END_IF;
  30:
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := ${kp}.0, TI := ${ti}.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := FALSE, MAN_OUT := 60.0, REV := ${reverse ? 'TRUE' : 'FALSE'});
    ThrottleCmd := PressurePid.OUT;
  180:
    GasOn := FALSE;
END_CASE;
${gasGuard ? 'IF NOT PumpReady THEN GasOn := FALSE; END_IF;' : ''}
`
}

const cases = (source: string): Record<string, boolean> => {
  const grade = gradeLab(lab7, source)
  return Object.fromEntries(grade.cases.map((result) => [result.id, result.passed]))
}

describe('Lab 7: the chamber pressure loop', () => {
  it('is the seventh Lab, and it is about the analog chamber', () => {
    expect(lab7.number).toBe(7)
    expect(lab7.id).toBe('lab-7-pressure-and-pid')
    expect(lab7.cell).toBe(efemCell)
  })

  it('passes its own reference solution', () => {
    const grade = gradeLab(lab7, lab7.reference)
    expect(grade.diagnostics ?? []).toEqual([])
    expect(grade.firstFailure).toBeNull()
    expect(grade.cases.every((result) => result.passed)).toBe(true)
    expect(grade.passed).toBe(true)
  })

  it('fails its starting program on every Case', () => {
    const grade = gradeLab(lab7, lab7.starting)
    expect(grade.passed).toBe(false)
    expect(grade.cases.filter((result) => result.passed)).toHaveLength(0)
  })

  it('refuses a Program that reads the simulator instead of the instrument', () => {
    // The whole Lab is "infer the process from the card". A Program that reads
    // the chamber's own truth would learn nothing and could pass without scaling
    // anything, so the checker does not let it in — and says which Tag to use.
    const grade = gradeLab(lab7, 'PressureMbar := ChamberPressure;')
    expect(grade.passed).toBe(false)
    expect(grade.diagnostics?.[0]?.message).toMatch(/hidden/)
  })

  it('reads the chamber through a scaled count, so an unscaled raw value fails', () => {
    expect(cases(program())['scales-the-gauge']).toBe(true)
    expect(cases(program({ scale: 'counts' }))['scales-the-gauge']).toBe(false)
  })

  it('needs the live zero: a correct span with no offset is still wrong', () => {
    // 5530 counts is 4 mA, and 4 mA is zero mbar. Scale the span and forget the
    // offset and every reading is three quarters of a millibar too high.
    expect(cases(program({ scale: 'no-live-zero' }))['scales-the-gauge']).toBe(false)
  })

  it('turns a reverse actuator round: forward action runs the pressure away', () => {
    expect(cases(program())['holds-the-setpoint']).toBe(true)
    expect(cases(program({ reverse: false }))['holds-the-setpoint']).toBe(false)
  })

  it('needs the integral: proportional only leaves an offset it cannot close', () => {
    const proportionalOnly = program({ kp: 400, ti: 0 })
    expect(cases(proportionalOnly)['holds-the-setpoint']).toBe(false)
  })

  it('fails a loop too sluggish to reach the setpoint in the time the lot allows', () => {
    // Measured on this plant: KP 8 / TI 6 climbs to 0.269 and sits there, three
    // hundredths under the recipe, for as long as the Case watches. A low gain
    // is not the safe choice; it is a loop that never disagrees with itself and
    // never arrives.
    expect(cases(program({ kp: 8, ti: 6 }))['holds-the-setpoint']).toBe(false)
  })

  it('fails a loop tuned hard enough to overshoot the recipe window', () => {
    const aggressive = program({ kp: 200, ti: 0.5 })
    expect(cases(aggressive)['no-overshoot']).toBe(false)
    // ...while the reference regulates inside it, so the Case is about tuning.
    expect(cases(program())['no-overshoot']).toBe(true)
  })

  it('fails a Program that opens the gas before anything is pumping', () => {
    expect(cases(program({ skipPumpUp: true, gasGuard: false }))['gas-needs-a-running-pump']).toBe(false)
  })

  it('fails a fault handler that acts but never reports or latches', () => {
    const quiet = program({ latchFault: false })
    const result = cases(quiet)
    expect(result['a-pump-fault-is-a-fault']).toBe(false)
    // Closing the gas is not enough on its own: the fault has to be said out loud,
    // or the tool looks healthy while it is not.
    expect(result['holds-the-setpoint']).toBe(true)
  })
})

describe('Lab 7: the machine behind the Cases', () => {
  it('latches the fault, and keeps it latched when the pump comes back', () => {
    const station = createStation(efemCell)
    station.load(lab7.reference)
    station.force('ProcessStart', true)
    station.advanceByMs(20000)
    expect(station.read('ProcessFault')).toBe(false)

    station.setInput('PumpFault', true)
    station.step(2)
    expect(station.read('ProcessFault')).toBe(true)
    expect(station.read('GasOn')).toBe(false)

    // The trip was a moment; the fault is a fact about the machine until reset.
    station.setInput('PumpFault', false)
    station.advanceByMs(1000)
    expect(station.read('ProcessFault')).toBe(true)
    expect(station.read('GasOn')).toBe(false)
  })

  it('declares itself ready only after it has settled, not when it touches the setpoint', () => {
    const station = createStation(efemCell)
    station.load(lab7.reference)
    station.force('ProcessStart', true)
    let firstInBand = -1
    let ready = -1
    for (let index = 0; index < 3000; index += 1) {
      station.step(1)
      const pressure = Number(station.read('ChamberPressure'))
      if (firstInBand < 0 && Math.abs(pressure - 0.3) <= 0.02 && station.read('GasOn') === true) firstInBand = index
      if (ready < 0 && station.read('PressureReady') === true) ready = index
    }
    expect(firstInBand).toBeGreaterThan(0)
    expect(ready).toBeGreaterThan(firstInBand)
  })
})
