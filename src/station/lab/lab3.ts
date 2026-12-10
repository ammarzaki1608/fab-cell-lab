import type { Lab } from './types'
import { efemCell } from '../cells/efem'

/**
 * Lab 3: the load port sequence.
 *
 * Lab 2 ended with a carrier sitting on the shelf, clamped by nothing and sealed
 * to nothing. Getting it to the point where the EFEM robot can reach the wafers
 * takes three actuators in a fixed order, each confirmed by a sensor, each
 * guarded by a timeout. That is sequence control, and it is where most real
 * equipment faults are born.
 */
export const lab3: Lab = {
  id: 'lab-3-load-port-sequence',
  number: 3,
  title: 'Load port sequence',
  briefing: [
    'The carrier is on the shelf. Nothing has clamped it, nothing has sealed it to the port, and the FOUP door is still shut — the wafers are not reachable. Three actuators do that, and they only work in one order.',
    'Clamp, dock, then open the door. The clamp pins grip the carrier; the dock plate carries it in to seal against the port door; the port door and the FOUP door then open together. Unload is the reverse — close the door, undock, unclamp — and each kind of motion is impossible until the one before it is complete.',
    'Every step is confirmed by a sensor, not by the command. You set ClampCmd and wait for ClampClosedSensor; you have not "clamped it" because you asked. Commands are what you want; sensors are what happened. A Program that advances on its own commands drives a machine that is not there yet, which is the most common way a sequence bends equipment.',
    'Give every step a watchdog. If a sensor does not confirm within a few seconds, something is jammed, a valve has no air, or a connector is loose — and the sequence must stop where it is and raise a fault, not fall through to the next step. This Lab faults a step after three seconds and parks in a fault state that commands nothing.',
    'Two rules about faults. A fault drops every command: the machine returns to its safe state, so the clamp releases and the door stays shut. And an emergency stop is not a pause — ES clears the step number, so when the stop is released the sequence starts from Idle rather than resuming a half-finished transfer behind your back.',
    'A CASE statement with a step number is the plainest way to write this, and the way most real equipment does it. Steps are numbered 10, 20, 30 rather than 1, 2, 3 so a step can be inserted later without renumbering everything that follows. This is the shape real load ports use; what is missing here is everything mechanical — the FOUP door latch keyed to the carrier, wafer mapping, the vacuum and the E15 interface details.',
  ],
  allowedTags: [
    'CarrierPresent',
    'LoadStart',
    'UnloadStart',
    'ES',
    'ClampCmd',
    'ClampClosedSensor',
    'ClampOpenSensor',
    'DockCmd',
    'DockInSensor',
    'DockOutSensor',
    'DoorOpenCmd',
    'DoorOpenSensor',
    'DoorClosedSensor',
    'SequenceStep',
    'SequenceFault',
  ],
  cell: efemCell,
  // Every command at once, on the strength of a button. It looks like a sequence
  // because the actuators are slow enough to arrive in roughly the right order.
  starting: `(* Everything at once. What could go wrong? *)
ClampCmd := LoadStart;
DockCmd := LoadStart;
DoorOpenCmd := LoadStart;
SequenceStep := 40;
SequenceFault := FALSE;
`,
  reference: `(* The load port sequence: clamp, dock, open — and the reverse to unload.
   Every step waits for a sensor, and every step has a 3 s watchdog.

   The step number lives in a Tag, not a local variable: this engine's VAR block
   declares function block instances only, and a step register belongs on the HMI
   anyway — the operator should be able to see which step the machine is on. *)
VAR
  ClampTimer : TON;
  DockTimer : TON;
  DoorTimer : TON;
  CloseTimer : TON;
  UndockTimer : TON;
  UnclampTimer : TON;
END_VAR

(* A fault commands nothing: the machine falls back to its safe state. *)
ClampCmd := FALSE;
DockCmd := FALSE;
DoorOpenCmd := FALSE;

(* An emergency stop is not a pause. Start again from Idle. *)
IF ES THEN
  SequenceStep := 0;
(* Release the button to clear the fault and start again. *)
ELSIF SequenceStep = 90 AND NOT LoadStart THEN
  SequenceStep := 0;
END_IF;

CASE SequenceStep OF
  0: (* Idle. A new sequence needs a carrier, a button and no emergency stop. *)
    IF CarrierPresent AND LoadStart AND NOT ES THEN
      SequenceStep := 10;
    ELSIF CarrierPresent AND UnloadStart AND NOT ES THEN
      SequenceStep := 60;
    END_IF;

  10: (* Clamp the carrier *)
    ClampCmd := TRUE;
    IF ClampClosedSensor THEN
      SequenceStep := 20;
    END_IF;

  20: (* Carry it in to the port door *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    IF DockInSensor THEN
      SequenceStep := 30;
    END_IF;

  30: (* Open the port and FOUP doors together *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF DoorOpenSensor THEN
      SequenceStep := 40;
    END_IF;

  40: (* Loaded: the EFEM robot may map and take wafers.
         The door is re-asserted here or the defaults above close it again. *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF UnloadStart THEN
      SequenceStep := 60;
    END_IF;

  60: (* Close the doors before anything moves *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    IF DoorClosedSensor THEN
      SequenceStep := 70;
    END_IF;

  70: (* Out of the port *)
    ClampCmd := TRUE;
    IF DockOutSensor THEN
      SequenceStep := 80;
    END_IF;

  80: (* Release the carrier for the OHT *)
    IF ClampOpenSensor THEN
      SequenceStep := 0;
    END_IF;

  90: (* Faulted. Nothing is commanded and nothing moves. *)
    SequenceStep := 90;
END_CASE;

(* One watchdog per step: only the live step's timer runs, and a step change
   drops the previous timer's IN, which resets it. *)
ClampTimer(IN := SequenceStep = 10, PT := T#3s);
DockTimer(IN := SequenceStep = 20, PT := T#3s);
DoorTimer(IN := SequenceStep = 30, PT := T#3s);
CloseTimer(IN := SequenceStep = 60, PT := T#3s);
UndockTimer(IN := SequenceStep = 70, PT := T#3s);
UnclampTimer(IN := SequenceStep = 80, PT := T#3s);

IF ClampTimer.Q OR DockTimer.Q OR DoorTimer.Q OR CloseTimer.Q OR UndockTimer.Q OR UnclampTimer.Q THEN
  SequenceStep := 90;
END_IF;

SequenceFault := SequenceStep = 90;
`,
  cases: [
    {
      id: 'load-in-order',
      title: 'The carrier is clamped, docked and opened, in that order',
      teaches: 'A sequence is judged by the order it happens in, not only by where it ends up.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true, note: 'the OHT has just set a carrier down' },
        { kind: 'set', tag: 'LoadStart', value: true, note: 'operator asks for a load' },
        {
          kind: 'check',
          label: 'the dock never commands before the clamp is home',
          expect: {
            kind: 'neverWhile',
            tag: 'DockCmd',
            value: true,
            whileTag: 'ClampClosedSensor',
            whileValue: false,
            forMs: 1200,
          },
        },
        {
          kind: 'check',
          label: 'the door never commands before the carrier is docked',
          expect: {
            kind: 'neverWhile',
            tag: 'DoorOpenCmd',
            value: true,
            whileTag: 'DockInSensor',
            whileValue: false,
            forMs: 3000,
          },
        },
        { kind: 'check', label: 'the clamp is home', expect: { kind: 'equals', tag: 'ClampClosedSensor', value: true } },
        { kind: 'check', label: 'the carrier is docked', expect: { kind: 'equals', tag: 'DockInSensor', value: true } },
        {
          kind: 'check',
          label: 'the doors are open and the wafers are reachable',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
        },
        { kind: 'check', label: 'no fault', expect: { kind: 'equals', tag: 'SequenceFault', value: false } },
      ],
    },
    {
      id: 'no-door-before-dock',
      title: 'The FOUP door does not open on a carrier that is not docked',
      teaches: 'An interlock is "never while", not "not yet": the door mechanism is only reachable through the port plate.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the port door stays shut until the carrier is docked',
          expect: {
            kind: 'neverWhile',
            tag: 'DoorOpenSensor',
            value: true,
            whileTag: 'DockInSensor',
            whileValue: false,
            forMs: 3000,
          },
        },
        {
          kind: 'check',
          label: 'and then it does open',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2500 },
        },
      ],
    },
    {
      id: 'a-stuck-step-faults',
      title: 'A step that never confirms raises a fault and goes no further',
      teaches: 'The watchdog is the difference between a sequence that stops and one that walks into a jam.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        // A clamp pin that never reports home: no air, a loose connector, a jam.
        { kind: 'set', tag: 'ClampClosedSensor', value: false, note: 'the clamp never seats' },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the clamp step times out and faults',
          expect: { kind: 'becomes', tag: 'SequenceFault', value: true, withinMs: 5000 },
        },
        { kind: 'check', label: 'it parks in the fault step', expect: { kind: 'equals', tag: 'SequenceStep', value: 90 } },
        {
          kind: 'check',
          label: 'and never docked or opened behind the fault',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: false, forMs: 500 },
        },
      ],
    },
    {
      id: 'unload-reverses-the-sequence',
      title: 'Unload closes, undocks and unclamps, in the reverse order',
      teaches: 'The reverse sequence is a second sequence with its own interlocks — not the load sequence run backwards.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the load completes first',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 6000 },
        },
        { kind: 'set', tag: 'LoadStart', value: false },
        { kind: 'set', tag: 'UnloadStart', value: true, note: 'now take it away' },
        {
          kind: 'check',
          label: 'it cannot undock with the doors still open',
          expect: {
            kind: 'neverWhile',
            tag: 'DockCmd',
            value: false,
            whileTag: 'DoorOpenSensor',
            whileValue: true,
            forMs: 2000,
          },
        },
        {
          kind: 'check',
          label: 'the doors close',
          expect: { kind: 'becomes', tag: 'DoorClosedSensor', value: true, withinMs: 2500 },
        },
        {
          kind: 'check',
          label: 'the carrier comes back out',
          expect: { kind: 'becomes', tag: 'DockOutSensor', value: true, withinMs: 3000 },
        },
        {
          kind: 'check',
          label: 'and the clamp releases it for the OHT',
          expect: { kind: 'becomes', tag: 'ClampOpenSensor', value: true, withinMs: 3000 },
        },
        { kind: 'check', label: 'back to idle', expect: { kind: 'equals', tag: 'SequenceStep', value: 0 } },
      ],
    },
    {
      id: 'nothing-moves-without-a-carrier',
      title: 'With no carrier on the shelf, nothing moves',
      teaches: 'A sequence starts on its preconditions, not on a button: the operator can press LOAD at an empty port all day.',
      steps: [
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the clamp stays open',
          expect: { kind: 'stays', tag: 'ClampOpenSensor', value: true, forMs: 1500 },
        },
        {
          kind: 'check',
          label: 'and the doors stay shut',
          expect: { kind: 'stays', tag: 'DoorClosedSensor', value: true, forMs: 500 },
        },
        { kind: 'check', label: 'with no fault raised', expect: { kind: 'equals', tag: 'SequenceFault', value: false } },
      ],
    },
    {
      id: 'es-is-not-a-pause',
      title: 'An emergency stop drops the commands and forgets the step',
      teaches: 'Resuming a half-finished sequence after a stop is how people get hurt: the step number must be cleared, not kept.',
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        { kind: 'advance', ms: 400, note: 'the clamp is on its way' },
        { kind: 'set', tag: 'ES', value: true, note: 'emergency stop' },
        {
          kind: 'check',
          label: 'the door command is dropped',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: false, forMs: 800 },
        },
        {
          kind: 'check',
          label: 'the step number is cleared',
          expect: { kind: 'equals', tag: 'SequenceStep', value: 0 },
        },
        {
          kind: 'check',
          label: 'and the clamp is released, not held',
          expect: { kind: 'becomes', tag: 'ClampOpenSensor', value: true, withinMs: 1500 },
        },
      ],
    },
  ],
}
