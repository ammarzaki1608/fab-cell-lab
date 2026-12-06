import { describe, expect, it } from 'vitest'
import { createStation, loadPortDoorCell } from '../station'
import { createSession } from './session'

const start = () => createSession(createStation(loadPortDoorCell))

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
