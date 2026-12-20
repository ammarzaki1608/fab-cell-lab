import { describe, expect, it } from 'vitest'
import { createStation } from '../station'
import { efemCell } from '../cells/efem'
import { createSession } from '../../app/session'
import { lab8 } from './lab8'
import { gradeLab } from './grade'
import type { LabCase } from './types'

/**
 * Lab 8: fault injection and full tool bring-up.
 *
 * The point of these tests is that the Case set can tell a bring-up from a
 * sequence: each one below is a mistake that is easy to write, easy to believe,
 * and fatal to a real tool, and each must fail the Case that teaches it. The
 * reference is a Program, not a claim — it passes all five.
 */

/** Does this Program pass that one Case? Grading one Case is much cheaper than five. */
function passes(caseId: string, source: string): boolean {
  const testCase = lab8.cases.find((item) => item.id === caseId) as LabCase
  const grade = gradeLab({ ...lab8, cases: [testCase] }, source)
  return grade.passed
}

/** The reference with one line of it replaced: a Program with one named mistake. */
function edit(from: string, to: string): string {
  expect(lab8.reference).toContain(from)
  return lab8.reference.replace(from, to)
}

const NO_DOCK_DEADLINE = edit(
  'DockTimer(IN := ToolStep = 30 OR ToolStep = 250, PT := T#4s);',
  'DockTimer(IN := FALSE, PT := T#4s);',
)

const ACK_IS_NOT_REPAIR = edit(
  `    ToolStep := 900;
    IF ResetBtn THEN
      ToolFault := FALSE;
      ToolStep := 0;
    END_IF;`,
  `    ToolStep := 900;
    IF DockInSensor THEN
      ToolFault := FALSE;
      ToolStep := 0;
    END_IF;`,
)

const NO_ACKNOWLEDGE = edit(
  `    ToolStep := 900;
    IF ResetBtn THEN`,
  `    ToolStep := 900;
    IF FALSE THEN`,
)

/** Resuming by starting the route over instead of reading the switches. */
const RESUME_FROM_THE_TOP = edit(
  `    IF ResetBtn THEN
      ToolFault := FALSE;
      ToolStep := 0;`,
  `    IF ResetBtn THEN
      ToolFault := FALSE;
      ToolStep := 10;`,
)

/**
 * The textbook safe state: every command off and the arm sent home. It is right
 * for a valve and wrong for a gripper — the grip lets go of a wafer that is in
 * the air, and the arm drives out through a gate that has just been told to shut.
 */
const NAIVE_SAFE_STATE = edit(
  `RobotStationCmd := RobotAtStation;
VacuumCmd := VacuumOk;`,
  `RobotStationCmd := Home;
VacuumCmd := FALSE;`,
)

/** No latching: the alarm is only as long as the condition that raised it. */
const NO_LATCH = edit(
  `IF WaferLost OR RobotBlocked OR PumpFault THEN
  ToolFault := TRUE;
END_IF;`,
  `ToolFault := WaferLost OR RobotBlocked OR PumpFault;`,
)

describe('Lab 8: full tool bring-up', () => {
  it('is the eighth and last Lab, and it is about the whole Cell', () => {
    expect(lab8.number).toBe(8)
    expect(lab8.id).toBe('lab-8-bring-up')
    expect(lab8.cell).toBe(efemCell)
    expect(lab8.cases.length).toBeGreaterThanOrEqual(4)
  })

  it('passes its own reference solution, and says so with no notes', () => {
    const grade = gradeLab(lab8, lab8.reference)
    expect(grade.diagnostics ?? []).toEqual([])
    expect(grade.firstFailure).toBeNull()
    expect(grade.cases.every((result) => result.passed)).toBe(true)
    expect(grade.passed).toBe(true)
  })

  it('fails its starting program on every Case', () => {
    const grade = gradeLab(lab8, lab8.starting)
    expect(grade.passed).toBe(false)
    expect(grade.cases.filter((result) => result.passed)).toHaveLength(0)
  })

  it('injects at least three different faults across its Cases', () => {
    const kinds = new Set<string>()
    for (const testCase of lab8.cases) {
      for (const step of testCase.steps) {
        if (step.kind === 'inject') kinds.add(step.fault.kind)
      }
    }
    expect([...kinds].sort()).toEqual(['slow-valve', 'stuck-sensor', 'vacuum-leak'])
  })
})

describe('Lab 8: the mistakes its Cases have to catch', () => {
  it('catches a sequence with no deadline on the dock', () => {
    // The dock is home and the switch lies. Without a deadline nothing ever
    // happens: no alarm, no safe state, and no way back.
    expect(passes('stuck-dock-sensor', lab8.reference)).toBe(true)
    expect(passes('stuck-dock-sensor', NO_DOCK_DEADLINE)).toBe(false)
    // ...and a fault is not a slower run: the golden route is unaffected.
    expect(passes('full-route', NO_DOCK_DEADLINE)).toBe(true)
  })

  it('catches an alarm that an operator cannot clear', () => {
    expect(passes('stuck-dock-sensor', NO_ACKNOWLEDGE)).toBe(false)
    expect(passes('stuck-dock-sensor', lab8.reference)).toBe(true)
  })

  it('catches a Program that lets the repair clear its own alarm', () => {
    // Acknowledge is not repair. If the switch coming right is what clears the
    // alarm, the alarm was an indicator and nobody ever learned anything.
    expect(passes('stuck-dock-sensor', ACK_IS_NOT_REPAIR)).toBe(false)
  })

  it('catches a resume that starts the route over instead of reading the switches', () => {
    // After the leak the wafer is still in the chamber. A sequence that resumes
    // from "ask for a carrier" tries to pick a wafer that is not in the carrier
    // and faults again.
    expect(passes('vacuum-leak', RESUME_FROM_THE_TOP)).toBe(false)
    expect(passes('vacuum-leak', lab8.reference)).toBe(true)
  })

  it('catches a safe state that drops the wafer the gripper was holding', () => {
    // The trap this Lab is built around: "everything off and go home" is the
    // right safe state for a valve and the wrong one for a gripper. Letting go
    // of a wafer that is in the air loses it, and the loss latches an alarm no
    // operator can clear.
    expect(passes('slow-slit-valve', NAIVE_SAFE_STATE)).toBe(false)
    expect(passes('slow-slit-valve', lab8.reference)).toBe(true)
    // The arm sent home through a shut slit valve is the same mistake in the
    // other direction: it blocks, and a blocked arm cannot be resumed.
    expect(passes('vacuum-leak', NAIVE_SAFE_STATE)).toBe(false)
  })

  it('catches an alarm that latches on the machine but not on the Program', () => {
    expect(passes('stuck-dock-sensor', NO_LATCH)).toBe(false)
  })
})

describe('Lab 8: the Cell behind the Cases', () => {
  it('runs one wafer from the OHT to a processed wafer home again', () => {
    const station = createStation(efemCell)
    station.useFoup({ slots: [2, 9], skewed: null })
    station.load(lab8.reference)
    station.setInput('ToolStart', true)

    const seen = new Set<string>()
    let reachMs = -1
    let mapped = 0
    for (let index = 0; index < 4000 && station.read('ToolDone') !== true; index += 1) {
      station.step(1)
      if (station.read('ChamberWaferPresent') === true && reachMs < 0) reachMs = station.simTimeMs()
      if (station.read('SlitValveOpenSensor') === true) seen.add('gate open')
      if (station.read('AlignerDone') === true) seen.add('aligned')
      if (station.read('GasOn') === true) seen.add('gas on')
      if (station.read('WaferHome') === true) seen.add('wafer home')
      // The map is cleared again when the door shuts, so the count has to be
      // read while the carrier it describes is still open.
      mapped = Math.max(mapped, Number(station.read('WaferCount')))
    }

    expect(station.read('ToolDone')).toBe(true)
    expect(station.read('ToolFault')).toBe(false)
    expect(mapped).toBe(2)
    expect(station.read('CarrierPresent')).toBe(false)
    expect([...seen].sort()).toEqual(['aligned', 'gas on', 'gate open', 'wafer home'])
    // The wafer spent time in the chamber being processed, and the whole route
    // is under the half minute the golden Case allows for each half of it.
    expect(reachMs).toBeGreaterThan(5000)
    expect(station.simTimeMs()).toBeLessThan(32000)
  })

  it('holds the alarm through the repair, and clears it only on acknowledge', () => {
    const station = createStation(efemCell)
    station.load(lab8.reference)
    station.setInput('ToolStart', true)
    // Let the carrier arrive, then make the dock switch lie.
    station.advanceByMs(4000)
    station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: false })
    station.advanceByMs(12000)
    expect(station.read('ToolFault')).toBe(true)
    expect(station.read('DockCmd')).toBe(false)

    station.repair('DockInSensor')
    station.advanceByMs(1000)
    expect(station.read('ToolFault')).toBe(true)

    station.setInput('ResetBtn', true)
    station.advanceByMs(500)
    expect(station.read('ToolFault')).toBe(false)
    expect(station.read('ToolStep')).not.toBe(900)
  })

  it('replays an injected fault in the visible Cell, at the step it is written', () => {
    const session = createSession(createStation(efemCell))
    session.handle({ type: 'load', source: lab8.reference })
    session.handle({
      type: 'replay',
      caseTitle: 'inject',
      steps: [
        { kind: 'inject', fault: { kind: 'stuck-sensor', tag: 'DockInSensor', value: true } },
        { kind: 'set', tag: 'ToolStart', value: true },
      ],
    })
    for (let index = 0; index < 20; index += 1) session.tick(50)
    const values = session.state.snapshot.values
    // A stuck switch is applied at once and stays: the dock never even started.
    expect(values.DockInSensor).toBe(true)
    expect(values.DockPosition).toBe(0)
  })
})
