import { efemCell } from '../cells/efem'
import type { Lab } from './types'

/**
 * Lab 7: chamber pressure, scaled and regulated.
 *
 * Every Lab so far has been digital: a sensor is a switch, and the Program reads
 * BOOLs. A real tool is mostly analog, and the two jobs that come with analog I/O
 * are the ones this Lab is about:
 *
 * - **Scaling.** The PLC never sees a pressure. It sees counts of a 4–20 mA loop,
 *   and someone has to turn those counts into millibar — once, in one place, and
 *   right, because every other number in the recipe is compared against it.
 * - **Regulation.** Pressure is held by a throttle valve that chokes the pump.
 *   More open means faster pumping means lower pressure, which is a *reverse*
 *   actuator: the loop's output has to rise when the measurement rises.
 *
 * The chamber models gas in, pump out, and a valve between them, so the loop has
 * something real to fight: a first-order plant with an actuator lag, gas flow as a
 * disturbance, and a pump that can trip.
 */

const BRIEFING = [
  'Analog I/O is where a Program stops being logic and starts being an instrument. The gauge on the chamber does not hand you a pressure: it drives a 4–20 mA loop, your input card turns that into counts, and you turn the counts into millibar. Every number the recipe cares about is in millibar, so a scaling mistake is not a cosmetic bug — it is a loop regulating the wrong quantity.',
  'Here the card is a 0–27648 count module over a 4–20 mA capacitance manometer with a 0–10 mbar span. `PressureRaw` is that count, and it is a *live zero* loop: the transmitter idles at 4 mA, which the card reads as 5530 counts, so zero pressure is not zero counts. `PressureMbar` is yours to fill in, and the dial in the 3D view is wired to it, so a wrong scale shows up as a needle pointing at the wrong number.',
  'The chamber itself: gas in through a process gas valve, pumped out through a throttle. The throttle is in series with the pump, so opening it pumps harder and drops the pressure — a *reverse* actuator. A loop that raises its output when the measurement is *above* setpoint is what a reverse actuator needs, and that is what `REV := TRUE` means on the PID block.',
  'Pressures of this scale take time. The chamber is 40 litres, the pump moves 40 litres a second, so pumping down is a first-order curve with a time constant of about one second, and it settles where gas flow and pumping speed balance: p = p_base + Q / S_eff. The PID has to find that balance and keep it while the plant moves.',
  'The recipe asks for 0.30 mbar. Three things are graded: your scaling is within a count of the truth, the loop reaches the setpoint and *stays* inside the recipe band, and it never leaves the ceiling above it while it regulates. There is also an interlock — gas only flows into a chamber with a running pump — and a fault: a pump that trips with gas on fills the chamber, so the gas must close and the fault must latch.',
  'The PID block is `PID`, and it exposes `TERM_P`, `TERM_I`, `TERM_D` and `SAT` so you can watch which part of the output is doing the work and whether the loop is sitting at a limit. The derivative acts on the measurement, not on the error, so a setpoint change does not arrive at the valve as a spike.',
  'Two habits carry over from earlier Labs and matter more here than anywhere: an interlock is a guard, not an ordering, so gas must be shut by a condition rather than by the sequence having got there first; and a fault is a latch, because a pump that tripped has not untripped itself when the pressure comes back down.',
]

const ALLOWED = [
  'PressureRaw',
  'PressureMbar',
  'PressureSetpoint',
  'ProcessStart',
  'PumpCmd',
  'PumpSpeed',
  'PumpReady',
  'PumpFault',
  'GasOn',
  'GasFlow',
  'ThrottleCmd',
  'ThrottlePosition',
  'ProcessStep',
  'ProcessFault',
  'PressureReady',
]

const STARTING = `(* Lab 7 — a starting program that runs the tool, badly.

   It does turn the pump on and it does let gas in, and the chamber will do
   something. It reads the gauge as if the counts were millibar, it never closes a
   loop, and it opens the gas valve whether or not anything is pumping. *)

PressureMbar := REAL(PressureRaw);

PumpCmd := TRUE;
GasOn := TRUE;
ThrottleCmd := 100.0;
`

const REFERENCE = `(* Lab 7 reference — scale the gauge, then close the loop.

   Three decisions carry this Program:

   1. The scale lives in exactly one statement. Every pressure in the Lab is in
      millibar because of that statement, so getting it right once is the whole
      measurement job.
   2. The loop starts from a manual pre-position, not from a wide-open valve.
      Handing a PID a 0.2 mbar error and a 100 % valve makes it slam the throttle
      shut and overshoot; a recipe positions the actuator first and lets the loop
      trim. That is what MAN and MAN_OUT are for.
   3. Gas is shut by a guard, not by a step. A sequence that happens to open the
      gas after the pump is running is an accident; a condition that closes it
      whenever the pump is not running is an interlock. *)
VAR
  PressurePid : PID;
  PrepositionTimer : TON;
  SettleTimer : TON;
END_VAR

(* 1. The instrument. 5530 counts is 4 mA, which is 0 mbar: the loop is a live
   zero, so the offset is part of the scale and not a detail. 27648 − 5530 is the
   16 mA the transmitter spends on ten millibar of range. *)
PressureMbar := (REAL(PressureRaw) - 5530.0) * 10.0 / 22118.0;

(* 2. Nothing is commanded unless a step below commands it. *)
PumpCmd := FALSE;
GasOn := FALSE;
ThrottleCmd := 100.0;

(* 3. A pump fault outranks the sequence, and it latches: a tripped pump has not
   untripped itself because the pressure came back down. *)
IF PumpFault THEN
  ProcessFault := TRUE;
END_IF;

IF ProcessFault THEN
  ProcessStep := 180;
END_IF;

(* 4. The sequence. *)
CASE ProcessStep OF
  0: (* Idle: pump off, gas shut, throttle open. *)
    PressureReady := FALSE;
    IF ProcessStart THEN
      ProcessStep := 5;
    END_IF;

  5: (* Bring the pump up before any gas goes in. *)
    PumpCmd := TRUE;
    PressureReady := FALSE;
    IF PumpReady THEN
      ProcessStep := 10;
    END_IF;

  10: (* Pump down past the recipe pressure with no gas. Admitting gas up here
         wastes it, and a loop with nothing flowing has nothing to regulate. *)
    PumpCmd := TRUE;
    IF PressureMbar < 0.2 THEN
      ProcessStep := 20;
    END_IF;

  20: (* Manual pre-position while the gas ramps: the throttle parks where the
         recipe expects it, so the loop inherits a small error, not a big one. *)
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := 60.0, TI := 2.0, TD := 0.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := TRUE, MAN_OUT := 60.0, REV := TRUE);
    ThrottleCmd := PressurePid.OUT;
    PrepositionTimer(IN := TRUE, PT := T#1500ms);
    IF PrepositionTimer.Q THEN
      ProcessStep := 30;
    END_IF;

  30: (* Automatic. Every parameter is set here too: an FB keeps what the last
         call gave it, so a call that leaves MAN to chance leaves the loop in
         manual for the rest of the lot. *)
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := 60.0, TI := 2.0, TD := 0.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := FALSE, MAN_OUT := 60.0, REV := TRUE);
    ThrottleCmd := PressurePid.OUT;

    (* "Ready" is a claim about settling, not about touching the setpoint. *)
    SettleTimer(IN := PressureMbar > PressureSetpoint - 0.02
                    AND PressureMbar < PressureSetpoint + 0.02,
                PT := T#2s);
    IF SettleTimer.Q THEN
      PressureReady := TRUE;
    END_IF;

  180: (* Faulted: gas shut, pump off, throttle open, nothing left in the
          chamber to protect. *)
    PressureReady := FALSE;
END_CASE;

(* 5. Gas into a chamber with no working pump has nowhere to go. *)
IF NOT PumpReady THEN
  GasOn := FALSE;
END_IF;
`

export const lab7: Lab = {
  id: 'lab-7-pressure-and-pid',
  number: 7,
  title: 'Chamber pressure and a PID loop',
  briefing: BRIEFING,
  allowedTags: ALLOWED,
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  cases: [
    {
      id: 'scales-the-gauge',
      title: 'Scale the gauge into millibar',
      teaches:
        'A raw count is not a pressure. One correct scaling statement is what makes every later comparison mean something.',
      steps: [
        {
          kind: 'check',
          label: 'the scaled pressure matches the gauge, in millibar',
          // The chamber is left at 6 mbar and nothing is pumping yet in idle, so
          // the truth is a constant the Case can name. A wrong span, a forgotten
          // offset, a live zero taken for a real zero and a lost decimal point
          // all miss it by far more than this.
          expect: { kind: 'approaches', tag: 'PressureMbar', value: 6, tolerance: 0.02, withinMs: 1000 },
        },
      ],
    },
    {
      id: 'holds-the-setpoint',
      title: 'Hold the recipe pressure',
      teaches:
        'Reaching a setpoint and staying on it are different claims: a loop that touches the band on its way past has regulated nothing.',
      steps: [
        { kind: 'set', tag: 'ProcessStart', value: true, note: 'the operator starts the recipe' },
        {
          kind: 'when',
          tag: 'GasOn',
          value: true,
          timeoutMs: 15000,
          note: 'the program never admitted gas',
        },
        {
          kind: 'check',
          label: 'the chamber reaches the recipe pressure and stays inside the band',
          expect: {
            kind: 'approaches',
            tag: 'ChamberPressure',
            value: 0.3,
            tolerance: 0.015,
            withinMs: 20000,
            forMs: 3000,
          },
        },
      ],
    },
    {
      id: 'no-overshoot',
      title: 'Regulate without leaving the pressure window',
      teaches:
        'A loop tuned too hard overshoots the recipe window even while it eventually lands on the setpoint. The ceiling is the process spec, not a formality.',
      steps: [
        { kind: 'set', tag: 'ProcessStart', value: true },
        { kind: 'when', tag: 'GasOn', value: true, timeoutMs: 15000, note: 'the program never admitted gas' },
        {
          kind: 'check',
          label: 'the loop reaches the recipe pressure and settles there',
          expect: {
            kind: 'approaches',
            tag: 'ChamberPressure',
            value: 0.3,
            tolerance: 0.02,
            withinMs: 20000,
            forMs: 1000,
          },
        },
        {
          kind: 'check',
          label: "the chamber never goes over the recipe's ceiling of 0.35 mbar",
          expect: { kind: 'max', tag: 'ChamberPressure', limit: 0.35, forMs: 8000 },
        },
      ],
    },
    {
      id: 'gas-needs-a-running-pump',
      title: 'Gas only flows into a chamber that is being pumped',
      teaches:
        'An interlock is a condition, not an ordering. Gas into a dead pump fills the chamber, and the pressure has nowhere to go but up.',
      steps: [
        { kind: 'set', tag: 'ProcessStart', value: true },
        {
          kind: 'check',
          label: 'the gas valve is never open while the pump is not ready',
          expect: { kind: 'neverWhile', tag: 'GasOn', value: true, whileTag: 'PumpReady', whileValue: false, forMs: 15000 },
        },
      ],
    },
    {
      id: 'a-pump-fault-is-a-fault',
      title: 'A tripped pump shuts the gas and latches',
      teaches:
        'Latch the fault, close the gas, and do not let the pressure coming back down talk the Program out of it. The consequence is physical: the model really does stop pumping.',
      steps: [
        { kind: 'set', tag: 'ProcessStart', value: true },
        { kind: 'when', tag: 'GasOn', value: true, timeoutMs: 15000, note: 'the program never admitted gas' },
        {
          kind: 'check',
          label: 'the loop is regulating before the fault',
          expect: { kind: 'approaches', tag: 'ChamberPressure', value: 0.3, tolerance: 0.02, withinMs: 20000 },
        },
        { kind: 'set', tag: 'PumpFault', value: true, note: 'the pump trips' },
        {
          kind: 'check',
          label: 'the fault latches within half a second',
          expect: { kind: 'becomes', tag: 'ProcessFault', value: true, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'the gas valve stays shut',
          expect: { kind: 'stays', tag: 'GasOn', value: false, forMs: 2000 },
        },
      ],
    },
  ],
}
