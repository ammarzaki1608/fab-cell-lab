import { describe, expect, it } from 'vitest'
import { createStation, efemCell } from '../station'
import { createSession } from './session'

const start = () => createSession(createStation(efemCell))

describe('Station session: the protocol the UI talks to', () => {
  it('reports Diagnostics when the Program will not load', () => {
    const session = start()

    const messages = session.handle({ type: 'load', source: 'DoorOpenCmd := Nope;' })

    const loaded = messages.find((message) => message.type === 'loaded')
    expect(loaded).toMatchObject({ type: 'loaded', ok: false })
  })

  it('advances Sim Time by wall time times the speed while running', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    session.handle({ type: 'run', running: true })
    session.handle({ type: 'speed', speed: 2 })

    session.tick(50)

    expect(session.state.snapshot.simTimeMs).toBe(100)
  })

  it('caps a long frame so a suspended tab cannot fast-forward the Sim', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    session.handle({ type: 'run', running: true })

    session.tick(30_000)

    expect(session.state.snapshot.simTimeMs).toBe(100)
  })

  it('does not advance Sim Time while stopped', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })

    session.tick(500)

    expect(session.state.snapshot.simTimeMs).toBe(0)
  })

  it('forces an input and reports it as forced until released', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := OpenBtn;' })
    session.handle({ type: 'run', running: true })

    session.handle({ type: 'force', name: 'DoorClosedSensor', value: false })
    session.tick(200)

    expect(session.state.forced).toContain('DoorClosedSensor')
    expect(session.state.snapshot.values.DoorClosedSensor).toBe(false)

    session.handle({ type: 'force', name: 'DoorClosedSensor', value: null })
    session.tick(200)

    expect(session.state.forced).not.toContain('DoorClosedSensor')
    expect(session.state.snapshot.values.DoorClosedSensor).toBe(true)
  })

  it('hands back a past Scan Snapshot on request', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := OpenBtn;' })
    session.handle({ type: 'setInput', name: 'OpenBtn', value: true })
    session.handle({ type: 'step', count: 4 })

    const messages = session.handle({ type: 'inspect', scan: 2 })
    const inspected = messages.find((message) => message.type === 'inspected')

    expect(inspected).toMatchObject({ type: 'inspected', snapshot: { scan: 2 } })
  })

  it('says so when the Scan it was asked for has aged out', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    session.handle({ type: 'step', count: 3 })

    const messages = session.handle({ type: 'inspect', scan: 99 })

    expect(messages).toContainEqual({ type: 'inspected', snapshot: null })
  })

  it('steps one Scan and stops running, so the learner can inspect it', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    session.handle({ type: 'run', running: true })

    session.handle({ type: 'step', count: 1 })

    expect(session.state.running).toBe(false)
    expect(session.state.snapshot.scan).toBe(1)
    expect(session.state.snapshot.values.DoorOpenCmd).toBe(true)
  })
})

describe('Session: replaying a failing Test Case in the visible Cell', () => {
  const SAFE = 'DoorOpenCmd := OpenBtn AND RobotHome AND NOT TransferActive;'
  const OPEN_CASE = [
    { kind: 'set' as const, tag: 'OpenBtn', value: true, note: 'operator presses OPEN' },
    {
      kind: 'check' as const,
      label: 'the door should open',
      expect: { kind: 'becomes' as const, tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
    },
  ]

  const tickUntilDone = (session: ReturnType<typeof start>, limit = 400) => {
    for (let index = 0; index < limit; index += 1) {
      if (session.state.replay === null) return index
      session.tick(100)
    }
    return limit
  }

  it('reloads the Program, starts from Scan 0 and slows the clock', () => {
    const session = start()
    session.handle({ type: 'load', source: SAFE })
    session.handle({ type: 'run', running: true })
    session.tick(50)

    session.handle({ type: 'replay', caseTitle: 'Opens when safe', steps: OPEN_CASE })

    expect(session.state.speed).toBe(0.25)
    expect(session.state.running).toBe(false)
    expect(session.state.snapshot.scan).toBe(0)
    // The set has already been applied, so the replay is waiting on the check.
    expect(session.state.replay).toEqual({
      caseTitle: 'Opens when safe',
      step: 2,
      total: 2,
      label: 'the door should open',
      stuck: false,
    })
  })

  it('advances at a quarter speed and reaches the end of a passing Case', () => {
    const session = start()
    session.handle({ type: 'load', source: SAFE })
    session.handle({ type: 'replay', caseTitle: 'case', steps: OPEN_CASE })

    session.tick(100)
    expect(session.state.snapshot.simTimeMs).toBe(25)

    tickUntilDone(session)
    expect(session.state.replay).toBeNull()
    expect(session.state.snapshot.values.DoorOpenSensor).toBe(true)
  })

  it('stops at the point the Cell disagrees with the Case, keeping the label', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := FALSE;' })
    session.handle({ type: 'replay', caseTitle: 'case', steps: OPEN_CASE })

    tickUntilDone(session)

    expect(session.state.replay?.stuck).toBe(true)
    expect(session.state.replay?.label).toBe('the door should open')
    expect(session.state.snapshot.simTimeMs).toBeGreaterThanOrEqual(2000)
    // A stuck replay is frozen: further ticks do not move the Sim.
    const frozen = session.state.snapshot.simTimeMs
    session.tick(100)
    expect(session.state.snapshot.simTimeMs).toBe(frozen)
  })
})

describe('Session: a replay waits on the Cell, not on the clock', () => {
  const WAIT = [
    { kind: 'set' as const, tag: 'OpenBtn', value: true },
    { kind: 'when' as const, tag: 'DoorOpenSensor', value: true, timeoutMs: 2000, note: 'wait until the door is open' },
    { kind: 'check' as const, label: 'then the door is open', expect: { kind: 'equals' as const, tag: 'DoorOpenSensor', value: true } },
  ]

  it('moves on the moment the Tag agrees, not after the whole budget', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := OpenBtn;' })
    session.handle({ type: 'replay', caseTitle: 'case', steps: WAIT })

    // The door takes 800 ms; the step's budget is 2000 ms.
    for (let index = 0; index < 60; index += 1) session.tick(100)
    expect(session.state.replay).toBeNull()
    expect(session.state.snapshot.values.DoorOpenSensor).toBe(true)
    expect(session.state.snapshot.simTimeMs).toBeLessThan(2000)
  })

  it('is stuck, not slow, when the Tag never agrees', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := FALSE;' })
    session.handle({ type: 'replay', caseTitle: 'case', steps: WAIT })

    // 120 ticks at a quarter speed is 3000 ms of Sim Time: past the 2000 ms budget.
    for (let index = 0; index < 120; index += 1) session.tick(100)
    expect(session.state.replay?.stuck).toBe(true)
    expect(session.state.replay?.label).toBe('wait until the door is open')
    expect(session.state.snapshot.simTimeMs).toBeGreaterThanOrEqual(2000)
  })
})

describe('Session: a frozen replay shows the failure, not just the verdict', () => {
  it('runs the whole "must stay" window instead of stopping on the first bad Scan', () => {
    const session = start()
    // The starting Program: the door opens during a transfer.
    session.handle({ type: 'load', source: 'DoorOpenCmd := OpenBtn;' })
    session.handle({
      type: 'replay',
      caseTitle: 'Stays shut while a transfer is running',
      steps: [
        { kind: 'set', tag: 'TransferActive', value: true },
        { kind: 'set', tag: 'OpenBtn', value: true },
        {
          kind: 'check',
          label: 'the command must stay FALSE',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: false, forMs: 500 },
        },
        { kind: 'check', label: 'never reached', expect: { kind: 'equals', tag: 'DoorOpenCmd', value: true } },
      ],
    })

    for (let index = 0; index < 200 && session.state.replay?.stuck !== true; index += 1) session.tick(100)

    // The window ran to its end (500 ms at 0.25×), so the learner saw the door
    // open, and the replay stops on the Case that graded as a failure at Scan 2.
    expect(session.state.replay?.stuck).toBe(true)
    expect(session.state.replay?.label).toBe('the command must stay FALSE')
    expect(session.state.snapshot.simTimeMs).toBeGreaterThanOrEqual(500)
    expect(session.state.snapshot.values.DoorOpenSensor).toBe(true)
  })

  it('stops a replay on the Scan an invariant breaks, not at the end of its window', () => {
    // An invariant has no "wrong at the end": the moment the door opens while
    // the carrier is not docked, the replay has something to show.
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := OpenBtn;' })
    session.handle({
      type: 'replay',
      caseTitle: 'No door before the dock',
      steps: [
        { kind: 'set', tag: 'OpenBtn', value: true },
        { kind: 'set', tag: 'DockOutSensor', value: true },
        {
          kind: 'check',
          label: 'the door must not open before the carrier is docked',
          expect: {
            kind: 'neverWhile',
            tag: 'DoorOpenCmd',
            value: true,
            whileTag: 'DockInSensor',
            whileValue: false,
            forMs: 5000,
          },
        },
      ],
    })

    for (let index = 0; index < 200 && session.state.replay?.stuck !== true; index += 1) session.tick(100)

    expect(session.state.replay?.stuck).toBe(true)
    expect(session.state.replay?.label).toBe('the door must not open before the carrier is docked')
    // Well inside the 5 s window: it stopped when the command came up.
    expect(session.state.snapshot.simTimeMs).toBeLessThan(1000)
  })

  it('injects a plant fault by hand, reports it, and repairs it', () => {
    const session = start()
    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    session.handle({ type: 'inject', fault: { kind: 'slow-valve', tag: 'DoorOpenCmd', factor: 4 } })
    session.tick(0)

    expect(session.state.injections).toEqual([{ kind: 'slow-valve', tag: 'DoorOpenCmd', factor: 4 }])

    session.handle({ type: 'repair', tag: 'DoorOpenCmd' })
    expect(session.state.injections).toEqual([])
  })

  it('refuses a fault the Cell cannot take without losing the session', () => {
    const session = start()
    session.handle({ type: 'inject', fault: { kind: 'stuck-sensor', tag: 'NoSuchTag', value: true } })
    expect(session.state.injections).toEqual([])

    session.handle({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    expect(session.state.loaded).toBe(true)
  })
})
