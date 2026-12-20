# Bring-up: faults, safe state and resume

Lab 8 is the capstone: one wafer, the whole route, one alarm. This is the doc for
the three ideas it is built from — **faults of the plant**, the **safe state**,
and **acknowledge and resume** — and for the two things about them that are easy
to get wrong.

## Faults belong to the plant, not to the Program

A fault is injected from outside the Program:

```ts
station.inject({ kind: 'stuck-sensor', tag: 'DockInSensor', value: false })
station.inject({ kind: 'slow-valve', tag: 'SlitValveCmd', factor: 8 })
station.inject({ kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 650 })
station.repair('DockInSensor')
station.injections()
```

There is one fault per Tag, `inject` replaces any earlier fault on the same Tag,
`repair` takes it out, and `reset()` clears them all. A fault is applied from
the next 1 ms substep, so it is deterministic on Sim Time: the same fault at the
same moment always produces the same run, which is what lets an autograder use
one. Naming a Tag no Mechanism owns throws — a fault that silently does nothing
is worse than no fault.

| Fault | Where it is applied | What the Program sees |
|---|---|---|
| `stuck-sensor` | in the Station's `io.write`, on top of every Mechanism: the machine keeps moving and the switch keeps lying | a sensor that disagrees with the machine |
| `slow-valve` | the Mechanism's own Motion Profile, rebuilt with `travelMs × factor` — the same valve, a longer stroke | a wait that outlasts its deadline |
| `vacuum-leak` | an extra gas load in the chamber's pressure equation, in sccm | a pumpdown that stops short of the recipe |

None of them is visible to control logic directly. That is the point: a Program
that could read the fault table would have nothing left to prove. It sees the
consequence through Tags, exactly as it would on a real tool.

The `vacuum-leak` number is the interesting one. The chamber is 40 L, the pump
40 L/s, and `sccmToMbarLitres` is 0.0127, so 650 sccm is `650 × 0.0127 / 40` =
**0.206 mbar** at full pump speed. The pump finds an equilibrium it cannot beat,
the pumpdown never reaches the 0.2 mbar recipe condition, and the wait runs out
— which from inside the sequence is indistinguishable from a stuck sensor or a
slow valve. That is why one mechanism, the watchdog, catches all three.

## Every wait has a deadline

A watchdog is a `TON` on the step you are waiting in, and its preset is *not*
how long the move takes on a good day. It is the longest honest time the wait
could possibly take, with room for the machine being bad. Measured on this Cell:

| Wait | Nominal | Watchdog |
|---|---|---|
| clamp / unclamp | 300 ms | 3 s |
| dock / undock | 730 ms to the seat (`travelMs` 1200) | 4 s |
| port door | 490 ms to the seat (`travelMs` 800) | 3 s |
| map sweep | with the door | 5 s |
| pick (vacuum switch) | 250 ms | 2 s |
| arm move | 740 ms to the seat (`travelMs` 1100) | 4 s |
| slit valve | 300 ms to the seat (`travelMs` 500); **2.9 s** at factor 8 | 2 s |
| pumpdown | 4.5 s | 12 s |
| the loop holding the band | 7.1 s to the band, + 2 s settle | 25 s |
| OHT collect | 3.4 s | 8 s |

Only the live step's timers run: `DockTimer(IN := ToolStep = 30 OR ToolStep = 250, PT := T#4s)`.
One watchdog per wait, one line each, and every one of them feeds the same
latch. A watchdog that trips is not a fault of the machine — it is evidence that
the machine stopped agreeing with the Program, and on a real tool that is
exactly when you want somebody to look.

## The safe state is structural

The cheap way to write a safe state is a step at the end that sets things off:

```
900: ClampCmd := FALSE; DockCmd := FALSE; ...
```

and it is wrong, because the Scan after it runs the rest of the Program again.
The safe state in the reference is the first thing every Scan does:

```
L_REQ := FALSE;
U_REQ := FALSE;
ClampCmd := FALSE;
DockCmd := FALSE;
DoorOpenCmd := FALSE;
AlignerStart := FALSE;
SlitValveCmd := FALSE;
PumpCmd := FALSE;
GasOn := FALSE;
ThrottleCmd := 100.0;
```

Every command is dropped, and only a step that needs one raises it again. So a
fault that redirects the sequence to a step which commands nothing leaves the
tool with nothing commanded — there is no shut-down routine to get wrong.

Two commands are deliberately **not** in that list, and that is the trap the Lab
is built around:

```
RobotStationCmd := RobotAtStation;
VacuumCmd := VacuumOk;
```

"Drop everything" is the right safe state for a valve and the wrong one for a
gripper. A gripper's safe state is whatever it is already holding: letting go of
a wafer that is in the air loses it, and the loss latches `WaferLost`, which no
operator can clear. And the safe state of a robot is to hold its station, not to
go home — an arm sent home from inside the chamber drives out through a slit
valve that has just been told to shut, blocks against it, and a blocked arm
cannot be resumed at all. Only the three steps that *place* a wafer
(`80`, `130`, `230`) ever drop the vacuum.

## Acknowledge is not repair

The fault latch is the Program's, not the machine's:

```
IF WaferLost OR RobotBlocked OR PumpFault THEN
  ToolFault := TRUE;
END_IF;
IF ... OR ValveTimer.Q OR PumpdownTimer.Q ... THEN
  ToolFault := TRUE;
END_IF;
IF ToolFault THEN
  ToolStep := 900;
END_IF;
```

and only an operator ends it:

```
900: ToolStep := 900;
     IF ResetBtn THEN
       ToolFault := FALSE;
       ToolStep := 0;
     END_IF;
```

Repairing the machine does not clear the alarm, and the Case checks it: after
`repair`, `ToolFault` must stay TRUE for half a second. An alarm that clears
itself is an indicator, and an operator who never acknowledges anything never
learns that anything happened. `ResetBtn` is the same operator button Lab 5
uses; `ToolStart` is the key switch, and the tool only runs while it is on.

`ToolFault` is wired to the SCADA tab as a critical alarm
(`tool-sequence-fault`), so the same event that stops the sequence appears as a
banner, an entry in the event log and a line on the tool's timeline.

## Resume reads the world

The operator's acknowledge says *continue*. It does not say *from where*: after
a fault the tool is half way through its route with a wafer somewhere inside it,
and the Program's own memory of where it got to is a guess. So step 0 is a
decision that reads the switches:

```
IF NOT CarrierPresent THEN 10
ELSIF NOT ClampClosedSensor THEN 20
ELSIF NOT DockInSensor THEN 30
ELSIF NOT DoorOpenSensor THEN 40
ELSIF NOT MapDone THEN 50
ELSIF ChamberWaferPresent THEN  (ProcessDone ? 180 : 140)
ELSIF ProcessDone THEN          (VacuumOk ? 200 : 220)
ELSIF AlignerWaferPresent THEN 90
ELSIF VacuumOk THEN             (AlignerDone ? 110 : 70)
ELSE 60
```

Two memory Tags are needed to disambiguate states the sensors cannot: `WaferHome`
says the port sequence is *finishing* rather than starting (a shut door means
"not opened yet" or "already closed"), and `AlignerDone` — the aligner's own
per-wafer flag — says a wafer on the blade has been aligned, so it is on its way
into the chamber and not on its way to the chuck.

Measured, on the reference:

| Case | Alarm at | Resumed and finished |
|---|---|---|
| golden route, no fault | — | 29.5 s |
| stuck dock sensor | 7.75 s | 38.6 s |
| slit valve × 8 slow | 9.39 s | 38.6 s |
| 650 sccm leak | 20.75 s | 51.8 s |

## What is not modelled

- **A lost wafer cannot be recovered.** `WaferLost` and `RobotBlocked` latch in
  the Mechanism and nothing in a Program clears them: they are cleared by a
  Station reset, not by an operator, so a resume after one is not possible and is
  not offered.
- **No mid-move wafer loss recovery.** There is one gripper and no wafer
  buffer: a wafer in the air is the wafer in the air.
- **The operator's buttons are levels.** `ToolStart` and `ResetBtn` are read as
  levels, not edge-detected: acknowledging while the machine is still broken
  resumes into the same fault, and that is the honest outcome, not a special
  case.
- **One carrier, one wafer at a time.** There is no lot scheduling, no second
  port, no carrier buffer inside the tool.
- **Faults are not random.** Nothing fails on its own: every fault in this Lab
  is written into a Test Case at a Scan, or injected by hand.
- **The fault table is injected by hand, not randomly.** Since ticket 16 the
  plant-fault table under the editor injects six of these faults from the
  browser (and the Sandbox runs the whole Cell ungraded); see
  `docs/sandbox-and-share.md`.
- **No SECS/GEM.** The host interface is still the Lab 5 MES Panel.
