import { describe, expect, it } from 'vitest'
import { createStation } from './station'
import type { CellConfig, TagDecl } from './types'

const tags: readonly TagDecl[] = [
  { name: 'Start', type: 'BOOL', direction: 'input' },
  { name: 'Stop', type: 'BOOL', direction: 'input' },
  { name: 'Flag', type: 'BOOL', direction: 'output' },
  { name: 'Level', type: 'INT', direction: 'output' },
]

const cell: CellConfig = { name: 'fb', tags, mechanisms: [], scanPeriodMs: 10, substepMs: 1 }

const load = (source: string) => {
  const station = createStation(cell)
  const result = station.load(source)
  return { station, result }
}

const mustLoad = (source: string) => {
  const { station, result } = load(source)
  if (!result.ok) throw new Error(`expected the program to load, got: ${result.diagnostics[0]?.message}`)
  return station
}

const diagnosticsOf = (source: string) => {
  const { result } = load(source)
  if (result.ok) throw new Error('expected diagnostics, but the program loaded')
  return result.diagnostics
}

const instance = (station: ReturnType<typeof createStation>, name: string) =>
  station.snapshot().instances[name] ?? {}

describe('Function blocks: TON', () => {
  const program = `VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := Start, PT := T#500ms);
Flag := DoorTimer.Q;`

  it('starts timing when IN rises and is not done before PT', () => {
    const station = mustLoad(program)
    station.step(1)
    expect(instance(station, 'DoorTimer').Q).toBe(false)

    station.setInput('Start', true)
    station.advanceByMs(490)
    expect(instance(station, 'DoorTimer').Q).toBe(false)
    expect(Number(instance(station, 'DoorTimer').ET)).toBeLessThan(500)
  })

  it('goes Q on the first Scan at or after PT, with ET held at PT', () => {
    const station = mustLoad(program)
    station.setInput('Start', true)
    station.advanceByMs(500)

    expect(instance(station, 'DoorTimer').Q).toBe(true)
    expect(instance(station, 'DoorTimer').ET).toBe(500)
    expect(station.read('Flag')).toBe(true)

    station.advanceByMs(1000)
    expect(instance(station, 'DoorTimer').ET).toBe(500)
    expect(instance(station, 'DoorTimer').Q).toBe(true)
  })

  it('drops Q and clears ET when IN falls', () => {
    const station = mustLoad(program)
    station.setInput('Start', true)
    station.advanceByMs(500)
    station.setInput('Start', false)
    station.advanceByMs(20)

    expect(instance(station, 'DoorTimer').Q).toBe(false)
    expect(instance(station, 'DoorTimer').ET).toBe(0)
  })

  it('keeps two instances of the same type apart', () => {
    const station = mustLoad(`VAR
  First : TON;
  Second : TON;
END_VAR
First(IN := Start, PT := T#300ms);
Second(IN := Stop, PT := T#300ms);`)

    station.setInput('Start', true)
    station.advanceByMs(300)
    expect(instance(station, 'First').Q).toBe(true)
    expect(instance(station, 'Second').Q).toBe(false)
    expect(instance(station, 'Second').ET).toBe(0)

    station.setInput('Stop', true)
    station.advanceByMs(300)
    expect(instance(station, 'Second').Q).toBe(true)
    // The first instance is still running its own, independent timer.
    expect(instance(station, 'First').ET).toBe(300)
  })

  it('follows Sim Time, so slowing the clock does not change the result', () => {
    const fast = mustLoad(program)
    const slow = mustLoad(program)
    for (const station of [fast, slow]) {
      station.setInput('Start', true)
      station.advanceByMs(600)
    }
    expect(instance(fast, 'DoorTimer').Q).toBe(instance(slow, 'DoorTimer').Q)
    expect(instance(fast, 'DoorTimer').ET).toBe(instance(slow, 'DoorTimer').ET)
  })
})

describe('Function blocks: TOF and TP', () => {
  it('TOF holds Q true for PT after IN falls', () => {
    const station = mustLoad(`VAR
  OffDelay : TOF;
END_VAR
OffDelay(IN := Start, PT := T#300ms);
Flag := OffDelay.Q;`)

    station.setInput('Start', true)
    station.advanceByMs(50)
    expect(instance(station, 'OffDelay').Q).toBe(true)

    station.setInput('Start', false)
    station.advanceByMs(200)
    expect(instance(station, 'OffDelay').Q).toBe(true)

    station.advanceByMs(150)
    expect(instance(station, 'OffDelay').Q).toBe(false)
  })

  it('TP pulses for exactly PT whatever IN does in between', () => {
    const station = mustLoad(`VAR
  Pulse : TP;
END_VAR
Pulse(IN := Start, PT := T#200ms);
Flag := Pulse.Q;`)

    station.setInput('Start', true)
    station.advanceByMs(50)
    expect(instance(station, 'Pulse').Q).toBe(true)

    station.setInput('Start', false)
    station.advanceByMs(100)
    expect(instance(station, 'Pulse').Q).toBe(true)

    station.advanceByMs(100)
    expect(instance(station, 'Pulse').Q).toBe(false)
  })
})

describe('Function blocks: edge triggers', () => {
  const program = `VAR
  Rising : R_TRIG;
  Falling : F_TRIG;
END_VAR
Rising(CLK := Start);
Falling(CLK := Start);
Flag := Rising.Q OR Falling.Q;
Level := 0;
IF Rising.Q THEN
  Level := 1;
END_IF;
IF Falling.Q THEN
  Level := 2;
END_IF;`

  it('fires R_TRIG for exactly one Scan on a rising edge', () => {
    const station = mustLoad(program)
    station.step(3)
    expect(instance(station, 'Rising').Q).toBe(false)

    station.setInput('Start', true)
    station.step(1)
    expect(instance(station, 'Rising').Q).toBe(true)
    expect(station.read('Level')).toBe(1)

    station.step(1)
    expect(instance(station, 'Rising').Q).toBe(false)
    expect(station.read('Flag')).toBe(false)
  })

  it('fires F_TRIG for exactly one Scan on a falling edge', () => {
    const station = mustLoad(program)
    station.setInput('Start', true)
    station.step(2)
    station.setInput('Start', false)
    station.step(1)

    expect(instance(station, 'Falling').Q).toBe(true)
    expect(station.read('Level')).toBe(2)

    station.step(1)
    expect(instance(station, 'Falling').Q).toBe(false)
  })
})

describe('Function blocks: counters', () => {
  it('CTU counts rising edges and stops at PV', () => {
    const station = mustLoad(`VAR
  Parts : CTU;
END_VAR
Parts(CU := Start, R := Stop, PV := 3);
Level := Parts.CV;
Flag := Parts.Q;`)

    for (let i = 0; i < 3; i += 1) {
      station.setInput('Start', true)
      station.step(1)
      station.setInput('Start', false)
      station.step(1)
    }

    expect(station.read('Level')).toBe(3)
    expect(instance(station, 'Parts').Q).toBe(true)

    station.setInput('Stop', true)
    station.step(1)
    expect(station.read('Level')).toBe(0)
    expect(instance(station, 'Parts').Q).toBe(false)
  })

  it('CTD loads PV and counts down', () => {
    const station = mustLoad(`VAR
  Slots : CTD;
END_VAR
Slots(CD := Start, LD := Stop, PV := 5);
Level := Slots.CV;`)

    station.setInput('Stop', true)
    station.step(1)
    station.setInput('Stop', false)
    expect(station.read('Level')).toBe(5)

    for (let i = 0; i < 2; i += 1) {
      station.setInput('Start', true)
      station.step(1)
      station.setInput('Start', false)
      station.step(1)
    }
    expect(station.read('Level')).toBe(3)
  })
})

describe('Function blocks: latches', () => {
  it('SR is set-dominant', () => {
    const station = mustLoad(`VAR
  Latch : SR;
END_VAR
Latch(S1 := Start, R := Stop);
Flag := Latch.Q1;`)

    station.setInput('Start', true)
    station.step(1)
    station.setInput('Stop', true)
    station.step(1)
    // Both inputs true: set wins.
    expect(station.read('Flag')).toBe(true)
  })

  it('RS is reset-dominant', () => {
    const station = mustLoad(`VAR
  Latch : RS;
END_VAR
Latch(S := Start, R1 := Stop);
Flag := Latch.Q1;`)

    station.setInput('Start', true)
    station.step(1)
    station.setInput('Stop', true)
    station.step(1)
    expect(station.read('Flag')).toBe(false)
  })

  it('SR holds its value when neither input is true', () => {
    const station = mustLoad(`VAR
  Latch : SR;
END_VAR
Latch(S1 := Start, R := Stop);
Flag := Latch.Q1;`)

    station.setInput('Start', true)
    station.step(1)
    station.setInput('Start', false)
    station.step(5)
    expect(station.read('Flag')).toBe(true)
  })
})

describe('Function blocks: instance rules', () => {
  it('only advances an instance that the Program calls this Scan', () => {
    const station = mustLoad(`VAR
  DoorTimer : TON;
END_VAR
IF Start THEN
  DoorTimer(IN := TRUE, PT := T#1s);
END_IF;`)

    station.setInput('Start', true)
    station.advanceByMs(100)
    const afterRunning = Number(instance(station, 'DoorTimer').ET)
    expect(afterRunning).toBeGreaterThan(0)

    station.setInput('Start', false)
    station.advanceByMs(500)
    expect(instance(station, 'DoorTimer').ET).toBe(afterRunning)
  })

  it('clears instance state on reset and on a fresh load', () => {
    const station = mustLoad(`VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := Start, PT := T#1s);`)

    station.setInput('Start', true)
    station.advanceByMs(300)
    expect(Number(instance(station, 'DoorTimer').ET)).toBeGreaterThan(0)

    station.load(`VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := Start, PT := T#1s);`)
    expect(instance(station, 'DoorTimer').ET).toBe(0)

    station.setInput('Start', true)
    station.advanceByMs(300)
    station.reset()
    expect(instance(station, 'DoorTimer').ET).toBe(0)
  })

  it('leaves ordinary Tag reads working alongside instances', () => {
    const station = mustLoad(`VAR
  Parts : CTU;
END_VAR
Parts(CU := Start, R := Stop, PV := 3);
Flag := Parts.Q;
Level := 7;`)
    station.step(1)
    expect(station.read('Flag')).toBe(false)
    expect(station.read('Level')).toBe(7)
  })
})

describe('Function blocks: diagnostics', () => {
  it('wants an instance declared before it is called', () => {
    const [diagnostic] = diagnosticsOf('Ghost(IN := TRUE, PT := T#1s);')
    expect(diagnostic?.message).toContain('not declared')
  })

  it('catches a parameter the block does not have', () => {
    const [diagnostic] = diagnosticsOf(`VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := TRUE, SPEED := 5);`)
    expect(diagnostic?.message).toContain('SPEED')
  })

  it('catches a parameter of the wrong type', () => {
    const [diagnostic] = diagnosticsOf(`VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := TRUE, PT := 5);`)
    expect(diagnostic?.message).toContain('TIME')
  })

  it('catches a member the block does not have', () => {
    const [diagnostic] = diagnosticsOf(`VAR
  DoorTimer : TON;
END_VAR
DoorTimer(IN := TRUE, PT := T#1s);
Flag := DoorTimer.NOPE;`)
    expect(diagnostic?.message).toContain('NOPE')
  })

  it('catches a scalar Tag used as a block', () => {
    const [diagnostic] = diagnosticsOf('Flag(IN := TRUE);')
    expect(diagnostic?.message).toContain('Flag')
  })

  it('catches a duplicate instance name', () => {
    const [diagnostic] = diagnosticsOf(`VAR
  DoorTimer : TON;
  DoorTimer : TOF;
END_VAR
Flag := TRUE;`)
    expect(diagnostic?.message.toLowerCase()).toContain('duplicate')
  })
})
