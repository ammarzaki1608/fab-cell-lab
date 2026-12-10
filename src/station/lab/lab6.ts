import { efemCell } from '../cells/efem'
import type { Lab } from './types'

/**
 * Lab 6: the wafer's journey.
 *
 * Everything before this Lab moved a carrier. This one moves a wafer: out of the
 * carrier, onto the aligner, through the slit valve and into the process chamber,
 * and back again — a real transfer, with a real vacuum gripper, and the one
 * sensor that makes all of it possible.
 *
 * The lesson is that a grip is a fact, not an intention. `VacuumCmd` is what the
 * Program wants; `VacuumOk` is a switch that reads vacuum when a wafer is on the
 * blade, a quarter of a second later. A Program that moves on the command carries
 * an empty blade for the rest of the transfer and every sensor downstream
 * disagrees with it — which is the most common way a real transfer ruins a lot.
 */
export const lab6: Lab = {
  id: 'lab-6-wafer-transfer',
  number: 6,
  title: 'Wafer transfer through the slit valve',
  briefing: [
    'The carrier is open and clamped on the port, and the wafers are reachable. This time it is one wafer that has to move: out of the carrier, onto the aligner, through the slit valve into the process chamber — and back into the carrier when the process is done.',
    'The robot is a two-link arm on a pivot: one servo turns it and one extends it, so a station is a bearing and a radius rather than a set of stops. It reports the station it is actually at (RobotAtStation) and whether it has settled there (RobotInPosition), because a servo commanded to a position is not a servo at that position.',
    'The gripper is a vacuum pad, and the whole Lab turns on it. VacuumCmd is what you want. VacuumOk is a switch that reads vacuum when a wafer is actually on the blade — about a quarter of a second after you ask. Move before that and the blade is empty; the transfer continues, every sensor downstream quietly disagrees, and the first sign of trouble is a chamber with no wafer in it.',
    'Every release is a sensor too. Set the wafer on the aligner chuck and AlignerWaferPresent appears; let it go in the chamber and ChamberWaferPresent appears. Then the aligner spins the wafer to find its notch, and AlignerDone tells you it is aligned — a flag that belongs to the wafer you aligned, which is why placing a different one clears it.',
    'The slit valve is the only way in and out of the chamber, and it is the one interlock in this Lab that is worth losing a job over. Open the valve, wait for SlitValveOpenSensor, and only then command the chamber. Command the chamber with the gate shut and the arm stops against it — RobotBlocked — because a real one would have crashed into it.',
    'Two faults to handle, and both are latches rather than pauses: a vacuum that drops while a wafer is on the blade (WaferLost, which is a dropped wafer and cannot be undone) and a grip that never comes up within a couple of seconds (a missed pick, or a valve with no air). A fault drops every command and stops the sequence where it is.',
    'What this Lab is not: there is no notch detection, no wafer thickness measurement, no edge-grip End Effector, and no double-slot check before a pick. A real EFEM verifies far more than this before it moves anything.',
  ],
  allowedTags: [
    'CarrierPresent',
    'DoorOpenSensor',
    'DockInSensor',
    'TransferStart',
    'TransferStep',
    'TransferFault',
    'TransferDone',
    'VacuumAlarm',
    'RobotStationCmd',
    'RobotAtStation',
    'RobotInPosition',
    'RobotBlocked',
    'VacuumCmd',
    'VacuumOk',
    'WaferLost',
    'AlignerStart',
    'AlignerWaferPresent',
    'AlignerDone',
    'SlitValveCmd',
    'SlitValveOpenSensor',
    'SlitValveClosedSensor',
    'ChamberWaferPresent',
  ],
  cell: efemCell,
  // One command, no sensors, no gate: the arm goes straight for the chamber and
  // the vacuum is assumed rather than confirmed.
  starting: `(* Straight there. The wafers can look after themselves. *)
RobotStationCmd := Chamber;
VacuumCmd := TRUE;
AlignerStart := TRUE;
TransferStep := 80;
TransferFault := FALSE;
VacuumAlarm := FALSE;
TransferDone := ChamberWaferPresent;
`,
  reference: `(* Lab 6: carrier to aligner to chamber, and back to the carrier.

   Two habits make this work. Every command is dropped at the top of the Scan and
   re-asserted by whichever step needs it, so no step can inherit the last one.
   And every move is confirmed by a sensor: RobotInPosition for the arm, VacuumOk
   for the grip, the chuck and the chamber for the wafer itself. *)
VAR
  PickTimer : TON;
  AlignerGripTimer : TON;
  ChamberGripTimer : TON;
END_VAR

(* Nothing is commanded unless a step below commands it. *)
SlitValveCmd := FALSE;
RobotStationCmd := Home;
VacuumCmd := FALSE;
AlignerStart := FALSE;

(* A dropped wafer latches an alarm: it is on the floor, not in the tool. *)
IF WaferLost THEN
  VacuumAlarm := TRUE;
END_IF;

(* Two kinds of fault. An alarm is one. The other is the arm pressed against a
   shut slit valve, which is the sequence telling you its order was wrong. *)
IF VacuumAlarm OR RobotBlocked THEN
  TransferFault := TRUE;
END_IF;

(* One watchdog per grip: a vacuum that never comes up is a missed pick, or a
   valve with no air. Only the live step's timer runs. *)
PickTimer(IN := TransferStep = 20, PT := T#2s);
AlignerGripTimer(IN := TransferStep = 60, PT := T#2s);
ChamberGripTimer(IN := TransferStep = 100, PT := T#2s);
IF PickTimer.Q OR AlignerGripTimer.Q OR ChamberGripTimer.Q THEN
  TransferFault := TRUE;
END_IF;

IF TransferFault THEN
  TransferStep := 180;
END_IF;

CASE TransferStep OF
  0: (* Idle. Nothing is in flight until someone asks for a transfer. *)
    TransferDone := FALSE;
    IF TransferStart THEN
      TransferStep := 10;
    END_IF;

  10: (* Face the carrier *)
    RobotStationCmd := LoadPort;
    IF RobotInPosition AND RobotAtStation = LoadPort THEN
      TransferStep := 20;
    END_IF;

  20: (* Take a wafer. The switch decides, not the command. *)
    RobotStationCmd := LoadPort;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      TransferStep := 30;
    END_IF;

  30: (* Carry it to the aligner *)
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Aligner THEN
      TransferStep := 40;
    END_IF;

  40: (* Set it on the chuck *)
    RobotStationCmd := Aligner;
    IF AlignerWaferPresent THEN
      TransferStep := 50;
    END_IF;

  50: (* Align it. The chuck owns the wafer now; the arm does not move. *)
    RobotStationCmd := Aligner;
    AlignerStart := TRUE;
    IF AlignerDone THEN
      TransferStep := 60;
    END_IF;

  60: (* Take it back, now aligned *)
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      TransferStep := 70;
    END_IF;

  70: (* Open the gate — and wait for it. The valve is not a suggestion. *)
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF SlitValveOpenSensor THEN
      TransferStep := 80;
    END_IF;

  80: (* Into the chamber *)
    RobotStationCmd := Chamber;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Chamber THEN
      TransferStep := 90;
    END_IF;

  90: (* Let go: the chamber has it *)
    RobotStationCmd := Chamber;
    SlitValveCmd := TRUE;
    IF ChamberWaferPresent THEN
      TransferStep := 100;
    END_IF;

  100: (* Take it back out. A real tool would process it first. *)
    RobotStationCmd := Chamber;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF VacuumOk THEN
      TransferStep := 110;
    END_IF;

  110: (* Out of the chamber before the gate moves *)
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Aligner THEN
      TransferStep := 120;
    END_IF;

  120: (* Now the gate can shut *)
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    IF SlitValveClosedSensor THEN
      TransferStep := 130;
    END_IF;

  130: (* Back to the carrier *)
    RobotStationCmd := LoadPort;
    VacuumCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = LoadPort THEN
      TransferStep := 140;
    END_IF;

  140: (* Put it back. The vacuum is already dropped: releasing is the default. *)
    RobotStationCmd := LoadPort;
    IF NOT VacuumOk THEN
      TransferStep := 150;
    END_IF;

  150: (* Done. A second transfer needs a second press. *)
    TransferDone := TRUE;
    IF NOT TransferStart THEN
      TransferStep := 0;
    END_IF;

  180: (* Faulted: every command above is dropped and nothing moves. *)
    TransferStep := 180;
END_CASE;
`,
  cases: [
    {
      id: 'full-round-trip',
      title: 'A wafer goes out to the chamber and comes back to its carrier',
      teaches: 'A transfer is judged by every sensor on the path, not by the arm arriving where it was told.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true, note: 'a carrier, clamped and open' },
        { kind: 'set', tag: 'DockInSensor', value: true },
        { kind: 'set', tag: 'DoorOpenSensor', value: true },
        { kind: 'set', tag: 'TransferStart', value: true, note: 'operator starts a transfer' },
        {
          kind: 'check',
          label: 'the wafer reaches the chamber',
          expect: { kind: 'becomes', tag: 'ChamberWaferPresent', value: true, withinMs: 16000 },
        },
        {
          kind: 'check',
          label: 'and the transfer finishes',
          expect: { kind: 'becomes', tag: 'TransferDone', value: true, withinMs: 20000 },
        },
        {
          kind: 'check',
          label: 'the chamber is empty again, because the wafer came back',
          expect: { kind: 'equals', tag: 'ChamberWaferPresent', value: false },
        },
        {
          kind: 'check',
          label: 'the chuck is empty too',
          expect: { kind: 'equals', tag: 'AlignerWaferPresent', value: false },
        },
        { kind: 'check', label: 'with no fault', expect: { kind: 'equals', tag: 'TransferFault', value: false } },
      ],
    },
    {
      id: 'slit-valve-interlock',
      title: 'The chamber is never commanded through a shut slit valve',
      teaches: 'One interlock, one order: the gate opens before the arm moves, or the arm hits the gate.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'DockInSensor', value: true },
        { kind: 'set', tag: 'DoorOpenSensor', value: true },
        { kind: 'set', tag: 'TransferStart', value: true },
        {
          kind: 'check',
          label: 'the chamber is never commanded while the gate is shut',
          expect: {
            kind: 'neverWhile',
            tag: 'RobotStationCmd',
            value: 3,
            whileTag: 'SlitValveOpenSensor',
            whileValue: false,
            forMs: 15000,
          },
        },
        {
          kind: 'check',
          label: 'the transfer completes',
          expect: { kind: 'becomes', tag: 'TransferDone', value: true, withinMs: 8000 },
        },
      ],
    },
    {
      id: 'aligner-cannot-be-skipped',
      title: 'No wafer enters the chamber unaligned',
      teaches: 'A wafer that never went near the aligner is a wafer the chamber will process crooked.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'DockInSensor', value: true },
        { kind: 'set', tag: 'DoorOpenSensor', value: true },
        { kind: 'set', tag: 'TransferStart', value: true },
        {
          kind: 'check',
          label: 'this wafer is aligned before the arm enters the chamber',
          expect: {
            kind: 'neverWhile',
            tag: 'RobotAtStation',
            value: 3,
            whileTag: 'AlignerDone',
            whileValue: false,
            forMs: 15000,
          },
        },
        {
          kind: 'check',
          label: 'and the transfer completes',
          expect: { kind: 'becomes', tag: 'TransferDone', value: true, withinMs: 8000 },
        },
      ],
    },
    {
      id: 'vacuum-lost-mid-move',
      title: 'A vacuum that fails mid-transfer raises an alarm and stops',
      teaches: 'A grip is a switch, not a command — and a wafer on the floor is not recoverable by waiting.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'DockInSensor', value: true },
        { kind: 'set', tag: 'DoorOpenSensor', value: true },
        { kind: 'set', tag: 'TransferStart', value: true },
        {
          kind: 'when',
          tag: 'VacuumOk',
          value: true,
          timeoutMs: 6000,
          note: 'wait until a wafer is actually on the blade',
        },
        { kind: 'set', tag: 'VacuumOk', value: false, note: 'the vacuum switch loses the wafer' },
        {
          kind: 'check',
          label: 'the lost wafer raises an alarm',
          expect: { kind: 'becomes', tag: 'VacuumAlarm', value: true, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'and the sequence stops',
          expect: { kind: 'becomes', tag: 'TransferFault', value: true, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'nothing goes into the chamber after that',
          expect: {
            kind: 'neverWhile',
            tag: 'RobotAtStation',
            value: 3,
            whileTag: 'VacuumAlarm',
            whileValue: true,
            forMs: 3000,
          },
        },
      ],
    },
    {
      id: 'a-missed-pick-faults',
      title: 'An empty carrier is a missed pick, not an empty transfer',
      teaches: 'Waiting for a sensor needs a deadline: without one, a missed pick waits forever and the tool looks busy.',
      foup: { slots: [], skewed: null },
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true, note: 'a carrier with nothing in it' },
        { kind: 'set', tag: 'DockInSensor', value: true },
        { kind: 'set', tag: 'DoorOpenSensor', value: true },
        { kind: 'set', tag: 'TransferStart', value: true },
        {
          kind: 'check',
          label: 'the grip times out and faults',
          expect: { kind: 'becomes', tag: 'TransferFault', value: true, withinMs: 6000 },
        },
        {
          kind: 'check',
          label: 'and nothing was ever gripped',
          expect: { kind: 'stays', tag: 'VacuumOk', value: false, forMs: 500 },
        },
        {
          kind: 'check',
          label: 'nor did a transfer finish',
          expect: { kind: 'equals', tag: 'TransferDone', value: false },
        },
      ],
    },
  ],
}
