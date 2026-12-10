import { describe, expect, it } from 'vitest'
import { efemCell } from '../cells/efem'
import { createStation } from '../station'
import { gradeLab } from './grade'
import { lab6 } from './lab6'

/** The carrier is open on the port: what Lab 3 leaves behind. */
const readyStation = (foup?: { slots: number[]; skewed: number | null }) => {
  const station = createStation(efemCell)
  if (foup) station.useFoup(foup)
  station.force('CarrierPresent', true)
  station.force('DockInSensor', true)
  station.force('DoorOpenSensor', true)
  station.force('TransferStart', true)
  return station
}

const load = (station: ReturnType<typeof createStation>, source: string): void => {
  const result = station.load(source)
  if (!result.ok) throw new Error(result.diagnostics.map((d) => d.message).join(' '))
}

const caseResult = (source: string, id: string) => {
  const grade = gradeLab(lab6, source)
  const found = grade.cases.find((candidate) => candidate.id === id)
  if (!found) throw new Error(`no Case '${id}'`)
  return found
}

describe('Lab 6: the wafer transfer machine', () => {
  it('carries one wafer to the chamber and puts it back in the carrier', () => {
    const station = readyStation()
    load(station, lab6.reference)
    let sawChamber = false
    let sawAligner = false
    for (let index = 0; index < 900; index += 1) {
      station.step(1)
      if (station.read('ChamberWaferPresent') === true) sawChamber = true
      if (station.read('AlignerWaferPresent') === true) sawAligner = true
    }
    expect(sawAligner).toBe(true)
    expect(sawChamber).toBe(true)
    // Out and back: the chamber and the chuck are empty and the arm is done.
    expect(station.read('ChamberWaferPresent')).toBe(false)
    expect(station.read('AlignerWaferPresent')).toBe(false)
    expect(station.read('TransferDone')).toBe(true)
    expect(station.read('TransferFault')).toBe(false)
    expect(station.read('VacuumAlarm')).toBe(false)
  })

  it('visits its stations in the order the sequence asks for', () => {
    const station = readyStation()
    load(station, lab6.reference)
    const visited: number[] = []
    for (let index = 0; index < 900; index += 1) {
      station.step(1)
      const at = Number(station.read('RobotAtStation'))
      if (visited[visited.length - 1] !== at) visited.push(at)
    }
    // Home, the carrier, the aligner, the chamber, the aligner, the carrier.
    expect(visited.slice(1, 7)).toEqual([1, 2, 3, 2, 1, 0])
  })

  it('does not move the arm until the vacuum switch has the wafer', () => {
    const station = readyStation()
    load(station, lab6.reference)
    for (let index = 0; index < 200; index += 1) {
      station.step(1)
      // Whenever the arm is between stations with a wafer, it was gripped first.
      if (station.read('RobotAtStation') === 2 && station.read('RobotInPosition') !== true) {
        expect(station.read('VacuumOk')).toBe(true)
      }
    }
  })
})

describe('Lab 6: grading', () => {
  it('passes the reference solution on every Case', () => {
    const grade = gradeLab(lab6, lab6.reference)
    const failed = grade.cases.filter((candidate) => !candidate.passed)
    expect(failed.map((candidate) => `${candidate.id}: ${candidate.failure?.message}`)).toEqual([])
    expect(grade.passed).toBe(true)
  })

  it('fails the starting Program on every Case', () => {
    const grade = gradeLab(lab6, lab6.starting)
    expect(grade.cases.every((candidate) => !candidate.passed)).toBe(true)
  })

  const noAligner = `(* The arm goes straight to the chamber: the aligner is skipped. *)
SlitValveCmd := FALSE;
RobotStationCmd := Home;
VacuumCmd := FALSE;
CASE TransferStep OF
  0: TransferDone := FALSE; IF TransferStart THEN TransferStep := 10; END_IF;
  10: RobotStationCmd := LoadPort;
      IF RobotInPosition AND RobotAtStation = LoadPort THEN TransferStep := 20; END_IF;
  20: RobotStationCmd := LoadPort; VacuumCmd := TRUE;
      IF VacuumOk THEN TransferStep := 30; END_IF;
  30: RobotStationCmd := Aligner; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF SlitValveOpenSensor THEN TransferStep := 40; END_IF;
  40: RobotStationCmd := Chamber; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = Chamber THEN TransferStep := 50; END_IF;
  50: RobotStationCmd := Chamber; SlitValveCmd := TRUE;
      IF ChamberWaferPresent THEN TransferStep := 60; END_IF;
  60: RobotStationCmd := Chamber; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF VacuumOk THEN TransferStep := 70; END_IF;
  70: RobotStationCmd := Aligner; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = Aligner THEN TransferStep := 80; END_IF;
  80: RobotStationCmd := Aligner; VacuumCmd := TRUE;
      IF SlitValveClosedSensor THEN TransferStep := 90; END_IF;
  90: RobotStationCmd := LoadPort; VacuumCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = LoadPort THEN TransferStep := 100; END_IF;
  100: RobotStationCmd := LoadPort;
      IF NOT VacuumOk THEN TransferStep := 110; END_IF;
  110: TransferDone := TRUE;
END_CASE;
`

  it('catches a wafer that never went near the aligner', () => {
    const result = caseResult(noAligner, 'aligner-cannot-be-skipped')
    expect(result.passed).toBe(false)
    expect(result.failure?.message).toContain('aligned before the arm enters the chamber')
    expect(result.failure?.message).toContain('AlignerDone was FALSE')
  })

  const gatedLate = `(* The chamber is commanded first and the gate opened afterwards. *)
SlitValveCmd := FALSE;
RobotStationCmd := Home;
VacuumCmd := FALSE;
TransferStep := 80;
RobotStationCmd := Chamber;
IF SlitValveOpenSensor THEN
  SlitValveCmd := FALSE;
END_IF;
`

  it('catches the chamber commanded through a shut slit valve', () => {
    const result = caseResult(gatedLate, 'slit-valve-interlock')
    expect(result.passed).toBe(false)
    expect(result.failure?.message).toContain('while SlitValveOpenSensor was FALSE')
  })

  const guessedGrip = `(* A grip "confirmed" by a timer instead of by the switch. *)
VAR
  GripTimer : TON;
END_VAR
SlitValveCmd := FALSE;
RobotStationCmd := Home;
VacuumCmd := FALSE;
AlignerStart := FALSE;
GripTimer(IN := TransferStep = 20 OR TransferStep = 60 OR TransferStep = 100, PT := T#100ms);
CASE TransferStep OF
  0: TransferDone := FALSE; IF TransferStart THEN TransferStep := 10; END_IF;
  10: RobotStationCmd := LoadPort;
      IF RobotInPosition AND RobotAtStation = LoadPort THEN TransferStep := 20; END_IF;
  20: RobotStationCmd := LoadPort; VacuumCmd := TRUE;
      IF GripTimer.Q THEN TransferStep := 30; END_IF;
  30: RobotStationCmd := Aligner; VacuumCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = Aligner THEN TransferStep := 40; END_IF;
  40: RobotStationCmd := Aligner;
      IF AlignerWaferPresent THEN TransferStep := 50; END_IF;
  50: RobotStationCmd := Aligner; AlignerStart := TRUE;
      IF AlignerDone THEN TransferStep := 60; END_IF;
  60: RobotStationCmd := Aligner; VacuumCmd := TRUE;
      IF GripTimer.Q THEN TransferStep := 70; END_IF;
  70: RobotStationCmd := Aligner; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF SlitValveOpenSensor THEN TransferStep := 80; END_IF;
  80: RobotStationCmd := Chamber; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = Chamber THEN TransferStep := 90; END_IF;
  90: RobotStationCmd := Chamber; SlitValveCmd := TRUE;
      IF ChamberWaferPresent THEN TransferStep := 100; END_IF;
  100: RobotStationCmd := Chamber; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF GripTimer.Q THEN TransferStep := 110; END_IF;
  110: RobotStationCmd := Aligner; VacuumCmd := TRUE; SlitValveCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = Aligner THEN TransferStep := 120; END_IF;
  120: RobotStationCmd := Aligner; VacuumCmd := TRUE;
      IF SlitValveClosedSensor THEN TransferStep := 130; END_IF;
  130: RobotStationCmd := LoadPort; VacuumCmd := TRUE;
      IF RobotInPosition AND RobotAtStation = LoadPort THEN TransferStep := 140; END_IF;
  140: RobotStationCmd := LoadPort;
      IF NOT VacuumOk THEN TransferStep := 150; END_IF;
  150: TransferDone := TRUE;
END_CASE;
`

  it('catches a Program that moves on a timer instead of on the vacuum switch', () => {
    // The arm is off the port by the time the vacuum would have built, so the
    // blade is empty and no wafer ever reaches the chamber — the failure the
    // whole Lab is about.
    const result = caseResult(guessedGrip, 'full-round-trip')
    expect(result.passed).toBe(false)
    expect(result.failure?.message).toContain('the wafer reaches the chamber')
  })

  it('catches a wait with no deadline', () => {
    // No grip watchdog: an empty carrier is waited on forever, and a tool that
    // waits forever reports itself busy rather than broken.
    const result = caseResult(noAligner, 'a-missed-pick-faults')
    expect(result.passed).toBe(false)
    expect(result.failure?.tag).toBe('TransferFault')
  })
})
