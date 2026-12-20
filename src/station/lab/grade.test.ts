import { describe, expect, it } from 'vitest'
import { compileProgram, createStation, efemCell } from '../index'
import type { CellConfig, TagValue } from '../types'
import { gradeLab } from './grade'
import { LABS, PROGRAMS, SANDBOX, findLab, lab1, labLabel } from './index'
import type { Lab } from './types'

const tinyCell: CellConfig = {
  name: 'Test cell',
  scanPeriodMs: 10,
  substepMs: 1,
  tags: [
    { name: 'Btn', type: 'BOOL', direction: 'input' },
    { name: 'Guard', type: 'BOOL', direction: 'input', initial: true },
    { name: 'Cmd', type: 'BOOL', direction: 'output' },
    { name: 'Lamp', type: 'BOOL', direction: 'output' },
    { name: 'Count', type: 'INT', direction: 'memory' },
  ],
  mechanisms: [],
}

const tinyLab = (steps: Lab['cases'][number]['steps'], reference: string, starting: string): Lab => ({
  id: 'tiny',
  number: 0,
  title: 'Tiny',
  briefing: [],
  allowedTags: tinyCell.tags.map((tag) => tag.name),
  cell: tinyCell,
  starting,
  reference,
  cases: [{ id: 'one-case', title: 'One case', teaches: 'nothing', steps }],
})

const GOOD = 'Cmd := Btn AND Guard;'

describe('Autograder: invariants', () => {
  // "X must never happen while Y" is the shape of almost every interlock, and it
  // is the only shape that can catch a Program which does the right things in
  // the wrong order — an instant check sees each step succeed on its own.
  const steps: Lab['cases'][number]['steps'] = [
    { kind: 'set', tag: 'Guard', value: false },
    { kind: 'check', label: 'the lamp never comes on behind an open guard', expect: { kind: 'neverWhile', tag: 'Lamp', value: true, whileTag: 'Guard', whileValue: false, forMs: 300 } },
  ]

  it('passes when the guarded Tag never comes up inside the window', () => {
    const grade = gradeLab(tinyLab(steps, 'Cmd := Btn AND Guard;\nLamp := Btn AND Guard;', ''), 'Cmd := Btn AND Guard;\nLamp := Btn AND Guard;')
    expect(grade.passed).toBe(true)
  })

  it('fails a Program that is right for an instant and wrong inside the window', () => {
    // The lamp blinks for exactly one Scan while the guard is open. Every
    // instant check in the Lab would still pass, and so would a Replay that
    // jumped to the verdict — this is the pulse `stays` was invented for.
    const flicker = 'Count := Count + 1;\nLamp := Count <= 1 AND NOT Guard;'
    const grade = gradeLab(tinyLab(steps, 'Lamp := FALSE;', flicker), flicker)
    expect(grade.passed).toBe(false)
    const failure = grade.firstFailure!
    expect(failure.tag).toBe('Lamp')
    expect(failure.expected).toBe('never TRUE while Guard is FALSE')
    expect(failure.actual).toBe('TRUE')
    expect(failure.message).toContain('Scan')
  })

  it('ignores a violation outside the guarded state', () => {
    // Lamp TRUE with the guard closed is allowed: the invariant is conditional,
    // and a checker that forgets the condition fails every correct Program.
    const grade = gradeLab(
      tinyLab(
        [{ kind: 'set', tag: 'Guard', value: true }, { kind: 'check', label: 'allowed', expect: { kind: 'neverWhile', tag: 'Lamp', value: true, whileTag: 'Guard', whileValue: false, forMs: 200 } }],
        'Lamp := TRUE;',
        '',
      ),
      'Lamp := TRUE;',
    )
    expect(grade.passed).toBe(true)
  })
})

describe('Autograder: pass and fail', () => {
  it('passes a Program that meets the Case', () => {
    const lab = tinyLab(
      [
        { kind: 'set', tag: 'Btn', value: true },
        { kind: 'check', label: 'command follows the button', expect: { kind: 'equals', tag: 'Cmd', value: true } },
      ],
      GOOD,
      'Cmd := Btn;',
    )
    const grade = gradeLab(lab, GOOD)
    expect(grade.passed).toBe(true)
    expect(grade.cases).toHaveLength(1)
    expect(grade.cases[0]?.failure).toBeNull()
    expect(grade.firstFailure).toBeNull()
  })

  it('reports the Scan, the Tag, the expected and the actual value at the first failure', () => {
    const lab = tinyLab(
      [
        { kind: 'set', tag: 'Btn', value: true },
        { kind: 'check', label: 'the guard must block it', expect: { kind: 'equals', tag: 'Cmd', value: false } },
        { kind: 'check', label: 'never reached', expect: { kind: 'equals', tag: 'Lamp', value: true } },
      ],
      GOOD,
      'Cmd := Btn;',
    )
    const grade = gradeLab(lab, 'Cmd := Btn;')
    expect(grade.passed).toBe(false)

    const failure = grade.firstFailure
    expect(failure).not.toBeNull()
    expect(failure!.tag).toBe('Cmd')
    expect(failure!.expected).toBe('FALSE')
    expect(failure!.actual).toBe('TRUE')
    expect(failure!.scan).toBeGreaterThan(0)
    expect(failure!.message).toContain('the guard must block it')
    // The Case stops at the first failure: the later check never runs.
    expect(grade.cases[0]?.scans).toBe(failure!.scan)
  })

  it('reports a Diagnostic instead of Cases when the Program never runs', () => {
    const lab = tinyLab(
      [{ kind: 'check', label: 'anything', expect: { kind: 'equals', tag: 'Cmd', value: true } }],
      GOOD,
      GOOD,
    )
    const grade = gradeLab(lab, 'Cmd := 5;')
    expect(grade.passed).toBe(false)
    expect(grade.diagnostics?.[0]?.message).toContain('Cannot assign')
    expect(grade.cases.every((result) => !result.passed)).toBe(true)
    expect(grade.firstFailure).toBeNull()
  })

  it('fails a becomes check that never happens, and says how long it waited', () => {
    const lab = tinyLab(
      [
        { kind: 'set', tag: 'Btn', value: true },
        { kind: 'check', label: 'the lamp should light', expect: { kind: 'becomes', tag: 'Lamp', value: true, withinMs: 100 } },
      ],
      'Cmd := Btn; Lamp := Btn;',
      'Cmd := Btn;',
    )
    const grade = gradeLab(lab, 'Cmd := Btn;')
    expect(grade.firstFailure?.tag).toBe('Lamp')
    expect(grade.firstFailure?.message).toContain('within 100 ms')
    expect(grade.firstFailure?.message).toContain('never happened')
    expect(grade.firstFailure?.simTimeMs).toBeGreaterThan(100)
  })

  it('fails a stays check on the Scan the value changed, not at the end of the window', () => {
    // The Program lights the lamp once, 50 ms in — a pulse that a "check at the
    // end of the window" grader would miss entirely.
    const pulsing = `VAR
  T : TON;
END_VAR
T(IN := Btn, PT := T#50ms);
Lamp := T.Q;`
    const lab = tinyLab(
      [
        { kind: 'set', tag: 'Btn', value: true },
        { kind: 'check', label: 'the lamp must hold steady', expect: { kind: 'stays', tag: 'Lamp', value: false, forMs: 500 } },
      ],
      GOOD,
      GOOD,
    )
    const grade = gradeLab(lab, pulsing)
    expect(grade.passed).toBe(false)
    expect(grade.firstFailure?.actual).toBe('TRUE')
    // Scan 1 latched the button and is already 10 ms of TON time (the documented
    // one-Scan deviation from OpenPLC), so ET reaches 50 ms at Scan 5, not 6.
    expect(grade.firstFailure?.scan).toBe(5)
  })

  it('is deterministic: the same Program fails on the same Scan every time', () => {
    const lab = tinyLab(
      [
        { kind: 'set', tag: 'Btn', value: true },
        { kind: 'check', label: 'x', expect: { kind: 'equals', tag: 'Cmd', value: false } },
      ],
      GOOD,
      GOOD,
    )
    const first = gradeLab(lab, 'Cmd := Btn;')
    const second = gradeLab(lab, 'Cmd := Btn;')
    expect(first.firstFailure).toEqual(second.firstFailure)
  })

  it('gives every Case a fresh Station, so one Case cannot set up another', () => {
    const lab: Lab = {
      ...tinyLab(
        [
          { kind: 'set', tag: 'Btn', value: true },
          { kind: 'check', label: 'counted', expect: { kind: 'equals', tag: 'Count', value: 1 } },
        ],
        '',
        '',
      ),
      cases: [
        {
          id: 'a',
          title: 'A',
          teaches: '',
          steps: [{ kind: 'check', label: 'button starts released', expect: { kind: 'equals', tag: 'Btn', value: false } }],
        },
        {
          id: 'b',
          title: 'B',
          teaches: '',
          steps: [{ kind: 'check', label: 'button is still released', expect: { kind: 'equals', tag: 'Btn', value: false } }],
        },
      ],
      starting: 'Lamp := Btn;',
      reference: 'Lamp := Btn;',
    }
    const grade = gradeLab(lab, 'Lamp := Btn;')
    expect(grade.passed).toBe(true)
    expect(grade.cases).toHaveLength(2)
  })

  it('fails a Case whose Program faults instead of throwing', () => {
    const lab = tinyLab(
      [{ kind: 'advance', ms: 20 }, { kind: 'check', label: 'x', expect: { kind: 'equals', tag: 'Cmd', value: true } }],
      GOOD,
      GOOD,
    )
    const grade = gradeLab(lab, 'WHILE TRUE DO Cmd := TRUE; END_WHILE;')
    expect(grade.passed).toBe(false)
    expect(grade.firstFailure?.message).toContain('ran 10000 times')
    expect(grade.firstFailure?.tag).toBe('—')
  })

  it('an initial value in the Cell is what the field signal starts at', () => {
    const station = createStation(tinyCell)
    expect(station.read('Guard')).toBe(true)
    station.setInput('Guard', false)
    expect(station.read('Guard')).toBe(false)
    station.reset()
    expect(station.read('Guard')).toBe(true)
  })
})

describe('Lab 1: EFEM door interlock', () => {
  it('the reference solution passes every Case', () => {
    const grade = gradeLab(lab1, lab1.reference)
    expect(grade.diagnostics).toBeNull()
    expect(grade.cases.filter((result) => !result.passed)).toEqual([])
    expect(grade.passed).toBe(true)
  })

  it('the starting Program fails, and fails on the interlock', () => {
    const grade = gradeLab(lab1, lab1.starting)
    expect(grade.passed).toBe(false)
    const failed = grade.cases.filter((result) => !result.passed).map((result) => result.id)
    expect(failed).toContain('blocked-during-transfer')
    expect(failed).toContain('blocked-robot-away')
    expect(grade.firstFailure?.tag).toBe('DoorOpenCmd')
  })

  it('catches the positive-feedback bug: reading the sensor the command moves', () => {
    const feedback = 'DoorOpenCmd := OpenBtn AND RobotHome AND NOT TransferActive AND NOT DoorOpenSensor;'
    const grade = gradeLab(lab1, feedback)
    expect(grade.passed).toBe(false)
    expect(grade.cases.find((result) => result.id === 'no-chatter')?.passed).toBe(false)
  })

  it('catches a latch that never releases', () => {
    const latched = `VAR
  Latch : SR;
END_VAR
Latch(S1 := OpenBtn AND RobotHome AND NOT TransferActive, R := NOT OpenBtn);
DoorOpenCmd := Latch.Q1;`
    const grade = gradeLab(lab1, latched)
    expect(grade.passed).toBe(false)
    expect(grade.cases.find((result) => result.id === 'closes-when-permissive-drops')?.passed).toBe(false)
  })

  it('catches an interlock evaluated once instead of every Scan', () => {
    const oncePerRun = `VAR
  Arm : R_TRIG;
END_VAR
Arm(CLK := OpenBtn);
IF Arm.Q THEN DoorOpenCmd := RobotHome AND NOT TransferActive; END_IF;`
    const grade = gradeLab(lab1, oncePerRun)
    expect(grade.passed).toBe(false)
    expect(grade.cases.find((result) => result.id === 'closes-when-permissive-drops')?.passed).toBe(false)
  })

  it('one pressed Scan is not enough to hold the door open', () => {
    // A Program that opens the door only on the press and then never touches it
    // again still passes: the door, once commanded open, stays open. That is the
    // Cell's behaviour, not the Program's — asserted here so the boundary is clear.
    const edgeOpen = `VAR
  Press : R_TRIG;
END_VAR
Press(CLK := OpenBtn AND RobotHome AND NOT TransferActive);
IF Press.Q THEN DoorOpenCmd := TRUE; END_IF;`
    const grade = gradeLab(lab1, edgeOpen)
    expect(grade.cases.find((result) => result.id === 'closes-when-permissive-drops')?.passed).toBe(false)
  })
})

describe('CI rule: every Lab teaches a gap', () => {
  it('has at least one Lab', () => {
    expect(LABS.length).toBeGreaterThan(0)
  })

  for (const lab of LABS) {
    it(`${lab.title}: the reference passes`, () => {
      const grade = gradeLab(lab, lab.reference)
      expect(grade.diagnostics).toBeNull()
      expect(grade.cases.filter((result) => !result.passed).map((result) => `${result.id}: ${result.failure?.message}`)).toEqual([])
    })

    it(`${lab.title}: the starting Program fails, for a reason`, () => {
      const grade = gradeLab(lab, lab.starting)
      expect(grade.passed).toBe(false)
      expect(grade.firstFailure).not.toBeNull()
    })

    it(`${lab.title}: only uses Tags the Cell actually has`, () => {
      const names = new Set(lab.cell.tags.map((tag) => tag.name))
      for (const tag of lab.allowedTags) expect(names.has(tag)).toBe(true)
      for (const testCase of lab.cases) {
        for (const step of testCase.steps) {
          if (step.kind === 'set') expect(names.has(step.tag)).toBe(true)
          if (step.kind === 'check') expect(names.has(step.expect.tag)).toBe(true)
        }
      }
    })

    it(`${lab.title}: every Case has an id, a title and something to teach`, () => {
      const ids = new Set<string>()
      for (const testCase of lab.cases) {
        expect(testCase.id).not.toBe('')
        expect(ids.has(testCase.id)).toBe(false)
        ids.add(testCase.id)
        expect(testCase.teaches.length).toBeGreaterThan(10)
        expect(testCase.steps.length).toBeGreaterThan(0)
      }
    })
  }
})

describe('Lab lookup', () => {
  it('finds a Lab by id', () => {
    expect(findLab('lab-1-efem-door-interlock')).toBe(lab1)
    expect(findLab('nope')).toBeUndefined()
  })

  it('Lab 1 offers every Tag of its Cell, and nothing else', () => {
    expect([...lab1.allowedTags].sort()).toEqual(efemCell.tags.map((tag) => tag.name).sort())
  })
})

describe('the grader agrees with the Station it grades', () => {
  it('grades the same values the visible Station would show', () => {
    const station = createStation(lab1.cell)
    station.load(lab1.reference)
    station.setInput('OpenBtn', true)
    station.advanceByMs(2000)
    const visible = station.read('DoorOpenSensor')

    const grade = gradeLab(lab1, lab1.reference)
    expect(grade.passed).toBe(true)
    expect(visible).toBe(true as TagValue)
  })
})

describe('the Sandbox', () => {
  it('is the whole Cell with no Test Cases, and is not one of the Labs', () => {
    expect(SANDBOX.cases).toEqual([])
    expect(LABS).not.toContain(SANDBOX)
    expect(PROGRAMS).toContain(SANDBOX)
    expect(findLab(SANDBOX.id)).toBe(SANDBOX)
    expect(labLabel(SANDBOX)).toBe('Sandbox')
    expect(labLabel(lab1)).toBe('Lab 1 · EFEM door interlock')
  })

  it('gives the learner every Tag of the Cell, the MES panel and a Program that compiles', () => {
    expect(SANDBOX.allowedTags).toEqual(SANDBOX.cell.tags.map((tag) => tag.name))
    expect(SANDBOX.mes).toBe(true)
    const result = compileProgram(SANDBOX.starting, SANDBOX.cell.tags)
    expect(result.ok).toBe(true)
  })
})
