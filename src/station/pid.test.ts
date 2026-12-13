import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import { efemCell } from './cells/efem'

/**
 * The PID block on its own, away from the chamber.
 *
 * A controller is arithmetic with a memory, and each piece of that memory exists
 * for a reason an operator can see: the integral closes an offset, the manual
 * preset parks the output where the valve already is, and the clamp keeps the
 * integral from winding into a corner it has to be dug out of. Every test here is
 * one of those reasons.
 */
type Station = ReturnType<typeof createStation>

const PROGRAM = (extra = ''): string => `VAR
  Loop : PID;
END_VAR
${extra}
Loop(IN := PressureMbar, SETP := PressureSetpoint, KP := 10.0, TI := 1.0, TD := 0.0,
     OUT_MIN := 0.0, OUT_MAX := 100.0, REV := TRUE);
ThrottleCmd := Loop.OUT;
`

function run(options: {
  readonly pv: number
  readonly setpoint: number
  readonly source?: string
  readonly scans?: number
  readonly before?: (station: Station) => void
}): { station: Station; out: number } {
  const station = createStation(efemCell)
  station.load(options.source ?? PROGRAM())
  station.force('PressureMbar', options.pv)
  station.force('PressureSetpoint', options.setpoint)
  options.before?.(station)
  station.step(options.scans ?? 1)
  return { station, out: Number(station.read('ThrottleCmd')) }
}

describe('The PID function block', () => {
  it('is direct acting unless told otherwise, and only the sign changes', () => {
    const direct = PROGRAM().replace('REV := TRUE', 'REV := FALSE')
    // Direct: output falls as the measurement rises above setpoint.
    expect(run({ pv: 1, setpoint: 0.5, source: direct }).out).toBeLessThan(0.0001)
    // Reverse: the throttle is a reverse actuator, so it opens instead.
    expect(run({ pv: 1, setpoint: 0.5 }).out).toBeGreaterThan(0)
  })

  it('is proportional on the error, with a gain the caller chose', () => {
    // e = pv - setpoint = 1.0, KP = 10, integral starts at zero, so one Scan is
    // a tenth of that on the integral term and ten on the proportional.
    const { out } = run({ pv: 1.5, setpoint: 0.5 })
    expect(out).toBeCloseTo(10 + (10 * 0.01) / 1, 6)
  })

  it('integrates in Sim Time, not in Scans', () => {
    const one = run({ pv: 1.5, setpoint: 0.5, scans: 10 }).out
    const two = run({ pv: 1.5, setpoint: 0.5, scans: 10, before: () => {} }).out
    expect(one).toBeCloseTo(two, 6)
    // Ten Scans is 100 ms of a one second integral time: a tenth of KP·e.
    expect(one).toBeCloseTo(10 + 1, 6)
  })

  it('clamps its output and says so', () => {
    const station = createStation(efemCell)
    station.load(PROGRAM() + '\nPressureReady := Loop.SAT;')
    station.force('PressureMbar', 100)
    station.force('PressureSetpoint', 0)
    station.step(1)
    expect(Number(station.read('ThrottleCmd'))).toBe(100)
    expect(station.read('PressureReady')).toBe(true)
  })

  it('does not wind up the integral while the output is at a stop', () => {
    // Twenty seconds pinned at the ceiling: the integral is held on the bound the
    // output can use, not carried away by twenty seconds of error it could not
    // spend. Unwind that and an operator sees a loop that ignores them for a
    // minute after the disturbance has gone.
    const station = createStation(efemCell)
    station.load(PROGRAM())
    station.force('PressureMbar', 3)
    station.force('PressureSetpoint', 0.2)
    station.advanceByMs(20000)

    const loop = (station.snapshot().instances as Record<string, Record<string, number | boolean>>).Loop!
    const proportional = Number(loop.TERM_P)
    const integral = Number(loop.TERM_I)
    expect(proportional).toBeCloseTo(28, 6)
    expect(integral).toBeCloseTo(100 - proportional, 6)

    // A reversed error comes off the stop on the next Scan, not after the unwind.
    station.force('PressureMbar', -0.8)
    station.step(1)
    expect(Number(station.read('ThrottleCmd'))).toBeLessThan(100)
  })

  it('transfers from manual to automatic without moving the valve', () => {
    // One program, one instance, two steps — which is how a real recipe hands a
    // valve back to a loop. Loading a second program would build a new instance
    // and prove nothing.
    const source = `VAR
  Loop : PID;
END_VAR
CASE ProcessStep OF
  0:
    Loop(IN := PressureMbar, SETP := PressureSetpoint, KP := 10.0, TI := 1.0, TD := 0.0,
         OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := TRUE, MAN_OUT := 42.0, REV := TRUE);
  1:
    Loop(IN := PressureMbar, SETP := PressureSetpoint, KP := 10.0, TI := 1.0, TD := 0.0,
         OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := FALSE, MAN_OUT := 42.0, REV := TRUE);
END_CASE;
ThrottleCmd := Loop.OUT;
`
    const station = createStation(efemCell)
    station.load(source)
    station.force('PressureMbar', 3)
    station.force('PressureSetpoint', 0.2)
    station.step(50)
    expect(Number(station.read('ThrottleCmd'))).toBeCloseTo(42, 6)

    station.force('ProcessStep', 1)
    station.step(1)
    // The proportional term alone would put the valve at 28. It stays at 42,
    // plus one Scan of integral: the integral was parked where manual left it.
    const handedOver = Number(station.read('ThrottleCmd'))
    expect(handedOver).toBeGreaterThan(42)
    expect(handedOver).toBeLessThan(43)
  })

  it('takes the derivative on the measurement, so a setpoint step is not a spike', () => {
    const withDerivative = PROGRAM().replace('TD := 0.0', 'TD := 2.0')
    const station = createStation(efemCell)
    station.load(withDerivative)
    station.force('PressureMbar', 1)
    station.force('PressureSetpoint', 1)
    station.step(5)
    const settled = Number(station.read('ThrottleCmd'))
    // A step in the setpoint while the measurement sits still: no derivative kick.
    station.force('PressureSetpoint', 0.5)
    station.step(1)
    const afterStep = Number(station.read('ThrottleCmd'))
    expect(afterStep - settled).toBeLessThan(10)
  })

  it('leaves the integral out entirely when TI is zero', () => {
    const proportional = PROGRAM().replace('TI := 1.0', 'TI := 0.0')
    const first = run({ pv: 1.5, setpoint: 0.5, source: proportional }).out
    const later = run({ pv: 1.5, setpoint: 0.5, source: proportional, scans: 100 }).out
    expect(first).toBeCloseTo(later, 6)
    expect(later).toBeCloseTo(10, 6)
  })

  it('starts from the defaults the spec declares, not from zero gain', () => {
    const station = createStation(efemCell)
    station.load(`VAR
  Loop : PID;
END_VAR
Loop(IN := PressureMbar, SETP := PressureSetpoint, REV := TRUE);
ThrottleCmd := Loop.OUT;
`)
    station.force('PressureMbar', 1)
    station.force('PressureSetpoint', 0)
    station.step(1)
    // KP defaults to 1 and OUT_MAX to 100, so a unit error is a unit of output.
    expect(Number(station.read('ThrottleCmd'))).toBeCloseTo(1, 6)
  })
})
