# Moving a Wafer

Everything before Lab 6 moved a *carrier*: a box of 25 wafers, handled as one
object with a door and a clamp. This Lab moves a **wafer** — 300 mm of silicon,
0.775 mm thick, with nothing to hold on to except its back face. That is what an
EFEM (Equipment Front End Module) exists for, and it is the part of a 300 mm tool
where the most expensive mistakes are made.

## The machine

```
        chamber                     the tool
    ┌──────────────┐
    │   ▓ wafer    │  ◄── slit valve (the only door)
    └──────┬───────┘
           │  ╲
        aligner  ╲  2-link arm on a pivot
           │      ╲
        ┌──┴───────╲──┐
        │            ╲ │
        └──────────────┘
              ▲
        load port (FOUP)
```

Four stations, and the arm reaches all of them: `Home`, `LoadPort`, `Aligner`,
`Chamber`. The names are the members of the `RobotStationCmd` Tag, so a Program
says `RobotStationCmd := Aligner` and never writes `2`.

## Two ways to say where an arm is

A real transfer robot is not a set of stops. It is **two servo axes**: one turns
the whole arm (theta) and one extends it (radius). Any point within reach is a
pair of numbers, and the Cell publishes exactly those two as `RobotTheta` and
`RobotRadius`.

The renderer then has a small problem: the scene wants a two-link arm with an
elbow, and the Station reports a polar position. So the renderer solves it:

```
wrist  = pivot + radius · (sin θ, cos θ)
elbow  = midpoint(pivot, wrist) ± n̂ · √(L² − (radius/2)²)
```

Two equal links of 0.18 m give a reach of 0.36 m, and the four stations sit
between 0.22 m and 0.32 m from the pivot — inside it, with margin. The elbow is
always chosen on the *same* side, or the arm would flip halfway through a sweep.

This split is deliberate and it is the same one a real tool makes: the controller
knows a taught polar position, and the mechanism that gets there is the robot's
business. The Program never sees a joint angle, and the renderer never guesses one.

## The vacuum switch is the sensor

The gripper is a vacuum pad. `VacuumCmd` turns the pump on. `VacuumOk` is a switch
that reads vacuum *when a wafer is on the blade* — about 250 ms after you ask,
because the volume between the pad and the wafer has to be pumped down first.

That 250 ms is the whole Lab:

```st
20: (* Take a wafer. The switch decides, not the command. *)
    RobotStationCmd := LoadPort;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      TransferStep := 30;
    END_IF;
```

Move on `VacuumCmd` and the arm leaves with an empty blade. Nothing complains.
The transfer continues, the chamber reports itself loaded, the lot is processed
with no wafer in it, and the first sign of trouble is a metrology step three days
later. This is exactly how it happens in a fab, and the grader has a Case that
fails a Program for it.

There is a second reason the switch matters. `VacuumOk` is written by the
mechanism and *read back* by it. Force it FALSE while a wafer is on the blade and
the mechanism concludes the wafer has gone: `WaferLost` latches, and nothing can
un-latch it — the wafer is on the floor of the EFEM, and that is a scrapped
wafer, not a retry.

## The slit valve

The process chamber is at vacuum and full of chemistry. The only way in is a
**slit** — 360 mm wide, 60 mm tall — and a gate valve that closes it.

The rule is one line long and it is not negotiable:

```st
70: SlitValveCmd := TRUE;
    IF SlitValveOpenSensor THEN TransferStep := 80; END_IF;
80: RobotStationCmd := Chamber;
```

A Program that commands the chamber first gets `RobotBlocked` instead of a
transfer, because the mechanism refuses to move the arm through a shut gate. A
real robot would have crashed into it; the simulator stalls, which is kinder and
teaches the same lesson. `RobotBlocked` is also a fault: the arm being pressed
against a closed gate is the *sequence* telling you its order was wrong.

The same rule holds on the way out. Closing the gate while the arm is still at
the chamber stalls the retreat too — otherwise a Program could shut the door on a
full arm and drag the wafer out through the wall, and nothing in the Cell would
say a word. The gate is the only way in *and* the only way out; blocked is
blocked, whichever direction you meant to go.

`RobotBlocked` is not latched: it is written every Scan from the state of the
arm and the gate, so opening the valve clears it by itself and the move resumes
from exactly where it stopped. That is deliberate — a stall the Program can
recover from by fixing its condition teaches more than a fault that needs a
reset. A Program that would rather stop than wait turns it into a latched fault
with one line, which is what the Lab 6 reference does.

The gate has to close before the arm can leave, too — in the other direction. The
reference pulls the arm back out to the aligner station *first*, and shuts the
valve in the next step:

```st
110: RobotStationCmd := Aligner;   (* out, through the open gate *)
     SlitValveCmd := TRUE;
     IF RobotInPosition AND RobotAtStation = Aligner THEN TransferStep := 120; END_IF;
120: SlitValveCmd := FALSE;        (* now the gate may move *)
     IF SlitValveClosedSensor THEN TransferStep := 130; END_IF;
```

## The aligner, and what "aligned" means

A 300 mm wafer has a **notch** on its edge. Photolithography needs every wafer
in the same orientation, so the aligner spins the wafer, finds the notch, and
rotates it to a fixed angle. `AlignerStart` starts the spin, `AlignerDone` says
it found what it was looking for.

`AlignerDone` belongs to **the wafer that was aligned**, not to the chuck. Taking
that wafer off does not un-align it; a *different* wafer arriving on the chuck
clears the flag, because that one has not been aligned yet. The grader's
`aligner-cannot-be-skipped` Case is a `neverWhile`:

> the arm is never at the chamber while `AlignerDone` is FALSE.

## A wait needs a deadline

Every step in the reference that waits for a sensor also has a **watchdog**:

```st
PickTimer(IN := TransferStep = 20, PT := T#2s);
AlignerGripTimer(IN := TransferStep = 60, PT := T#2s);
ChamberGripTimer(IN := TransferStep = 100, PT := T#2s);
IF PickTimer.Q OR AlignerGripTimer.Q OR ChamberGripTimer.Q THEN
  TransferFault := TRUE;
END_IF;
```

One timer per grip, and only the live step's timer runs, because `IN` is FALSE
for every other step and a `TON` resets when its input drops.

Without a deadline, an empty carrier is a Program that waits forever at step 20
and reports itself *busy* — the most damaging failure mode a tool has, because a
busy tool looks like a healthy tool on an availability report. The
`a-missed-pick-faults` Case gives the Program an empty carrier and demands a
fault.

## Faults are latches, not pauses

Two faults, one shape:

```st
IF WaferLost THEN VacuumAlarm := TRUE; END_IF;
IF VacuumAlarm OR RobotBlocked THEN TransferFault := TRUE; END_IF;
IF TransferFault THEN TransferStep := 180; END_IF;
```

Step 180 commands nothing, so every default above it (`SlitValveCmd := FALSE`,
`RobotStationCmd := Home`, `VacuumCmd := FALSE`) takes effect and the arm goes
home. A fault is not a pause: pausing a transfer keeps the commands asserted,
and a tool that pauses with its arm inside a chamber is a tool that will move
again the moment someone presses start.

`TransferFault` latches. Clearing it needs a `ResetBtn` and a decision by
somebody who has seen a wafer on the floor — which is Lab 7's alarm handling and
deliberately not this Lab's.

## Two habits that make this Program work

**Commands are dropped at the top of every Scan.** The four defaults at the top of
the reference mean no step inherits the last step's commands. Step 140 releases
the wafer in the carrier simply by *not* setting `VacuumCmd`:

```st
140: RobotStationCmd := LoadPort;
     IF NOT VacuumOk THEN TransferStep := 150; END_IF;
```

This is the same discipline as Lab 3's sequence, and it fails the same way if you
forget it: a step that only sets the step number inherits the previous step's
open gate.

**Every move is confirmed by a sensor.** `RobotInPosition` for the arm, `VacuumOk`
for the grip, `AlignerWaferPresent` / `ChamberWaferPresent` for the wafer. Not one
step in the reference advances on a timer alone. A robot move has no jam sensor —
it is a servo loop that either arrives or faults — so "commanded" is not the same
as "arrived", and `RobotInPosition` is what closes the gap.

## What this Lab does not model

- **No notch detection.** `AlignerDone` is a switch; there is no camera, no edge
  sensor and no angle.
- **No slot-level pick.** The arm reaches a taught mid-slot height, not slot 7.
  Real tools track which slot they took from, which is why a carrier map matters.
- **No edge-grip End Effector.** A real 300 mm blade grips the wafer's edge; ours
  is a flat pad, so the wafer is not held against sliding. Nothing in the Lab
  depends on it.
- **No double-slot check, no cross-slot check before the pick.** Lab 4's
  `MapCross` is the flag a real tool would use, but combining them is left to a
  later Lab.
- **No process.** Step 100 picks the wafer straight back out of the chamber. Real
  processing is Lab 7's `ProcessTime`, and this Lab deliberately does not have
  one.
- **No wafer history.** `WaferLost` says a wafer is gone; nothing says *which*
  one, because a real tool would need its carrier map and its slot record to know.
