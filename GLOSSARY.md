# Fab Cell Lab

A browser lab where a learner programs a simulated 300 mm semiconductor front-end tool, and the overhead transport above it, in IEC 61131-3, and an autograder checks the result scan by scan.

## Simulation

**Cell**:
The whole simulated scene: one **Tool**, its **Load Ports**, and the **OHT** rail segment above them.
_Avoid_: scene, plant, factory, machine

**Tool**:
The 300 mm front-end process tool: **EFEM**, **Aligner**, **Transfer Robot** and one **Process Chamber**.
_Avoid_: equipment, machine

**Mechanism**:
One moving or sensing thing in the **Cell** (a cylinder, axis, valve, sensor) whose state is advanced by a **Motion Profile** and exposed only through **Tags**.
_Avoid_: part, actor, object, entity

**Motion Profile**:
The kinematic law a **Mechanism** follows when commanded (pneumatic extend with damped end-stop, S-curve servo move), stepped on **Sim Time**. Not a physics simulation.
_Avoid_: animation, tween, physics

**Sim Time**:
The simulation's own clock, owned by the sim worker; every scan, timer, motion and trend follows it, never wall-clock.
_Avoid_: real time, game time

**Station**:
The headless, deterministic runtime that owns one **Cell**, one loaded **Program** and the **Sim Time** clock. It is the single test seam.
_Avoid_: engine, simulator, runtime (alone)

**Process Model**:
The first-order or rule-based model that produces an analog reading from **Mechanism** state, e.g. chamber pressure during pumpdown.
_Avoid_: physics model

**Fault**:
A deliberately injected abnormal condition in a **Mechanism** or **Process Model**. It belongs to the plant, not to the **Program**: control logic only ever meets it as a **Tag** that disagrees with the machine.
_Avoid_: bug, error, failure mode

**Plant Fault**:
One of three named faults, injected on the **Tag** it acts on and held until repaired: a **Stuck Sensor**, a **Slow Valve** or a **Vacuum Leak**. One per Tag; deterministic on **Sim Time**.
_Avoid_: alarm (an alarm is the supervisor's opinion; a plant fault is a fact about the machine)

**Stuck Sensor**:
A **Plant Fault** that makes a Mechanism's switch report a fixed value while the machine keeps moving. Applied where every sensor is written, so no Mechanism has to cooperate with it.
_Avoid_: dead sensor (the sensor is not dead — it lies)

**Slow Valve**:
A **Plant Fault** that multiplies a two-position actuator's travel time by a factor: the same valve with a longer stroke, same end stops, same seat switches.
_Avoid_: jammed valve (a jam never arrives; a slow valve arrives late)

**Vacuum Leak**:
A **Plant Fault** that adds a gas load, in sccm, to the chamber's pressure equation, so the pump settles at an equilibrium it cannot beat.
_Avoid_: vacuum failure (the pump is working)

**Watchdog**:
A **Timer** on the step a sequence is waiting in, set to the longest honest time that wait could take. Its expiry is the only evidence that the machine has stopped agreeing with the **Program**.
_Avoid_: timeout (a timeout is the expiry; a watchdog is the guard)

**Safe State**:
The state a tool is in when no step is commanding anything: every command dropped at the top of the Scan and only re-asserted by a step that needs it. Not "everything off" — a gripper's safe state is what it is holding, an arm's is where it is.
_Avoid_: shutdown, stop (a stop is an action; the safe state is a structure)

**Acknowledge (operator)**:
The operator's press that clears the **Program's** fault latch. Distinct from **Acknowledge** of a SCADA alarm, and distinct from repair: a repaired machine does not clear its own alarm.
_Avoid_: reset (a reset restarts the **Station**)

**Resume**:
Continuing a sequence after an acknowledged fault by *reading the switches* rather than remembering where the tool was: the resume step is a decision from the world, not a jump back to a stored step number.
_Avoid_: restart (a restart begins again; a resume picks the tool up where it actually is)

**Bring-up**:
The night a tool is turned on for the first time: every module in one order, on one wafer, with one alarm. **Lab 8**.
_Avoid_: commissioning (that is the customer's acceptance; a bring-up is the engineer's)

## PLC

**Tag**:
A named, typed variable in the **Tag Table**. The only way anything (**Program**, HMI, **SCADA**, **MES Panel**, **Autograder**) reads or changes the **Cell**.
_Avoid_: signal, variable (for I/O), point, address

**Tag Table**:
The set of all **Tags** for a **Cell**: inputs written by **Mechanisms**, outputs read by them, and memory tags owned by the **Program**.
_Avoid_: I/O map, symbol table, memory map

**Program**:
A checked IEC 61131-3 program the **Station** runs. Structured Text is its canonical form; ladder is a **Front End** that lowers to it.
_Avoid_: script, code, logic (as a noun)

**Front End**:
A language reader (Structured Text, ladder) that produces a checked **Program** or **Diagnostics**.
_Avoid_: compiler, parser (alone)

**Scan**:
One cycle of the **Station**: latch inputs, execute the **Program**, write outputs. Numbered from 0.
_Avoid_: tick, cycle, frame, loop

**Scan Snapshot**:
The full **Tag Table** values at the end of one **Scan**, plus which statement last wrote each **Tag**.
_Avoid_: dump, state, trace

**Diagnostics**:
Located problems a **Front End** reports for program text it could not check.
_Avoid_: errors, lint

## Lab

**Lab**:
One graded exercise: a briefing, a starting **Program**, a **Cell** configuration and a set of **Test Cases**.
_Avoid_: exercise, level, lesson, challenge

**Test Case**:
A scripted sequence of **Tag** writes, **Sim Time** advances and assertions, run against a **Station** with no rendering.
_Avoid_: check, unit test, scenario

**Autograder**:
The runner that executes a **Lab**'s **Test Cases** and reports pass/fail with the failing **Scan** number.
_Avoid_: grader, checker (that word is the **Front End**'s)

**Sandbox**:
The ungraded free-programming mode of the **Cell**.
_Avoid_: playground, free mode

## Fab vocabulary

**FOUP**:
The sealed 25-slot carrier that holds 300 mm wafers between tools.
_Avoid_: pod, cassette, carrier (alone)

**Load Port**:
The docking station on the **Tool** where a **FOUP** is set down, clamped, opened and mapped.
_Avoid_: loader, input station

**EFEM**:
Equipment Front End Module: the clean mini-environment between the **Load Ports** and the **Process Chamber**, housing the **Transfer Robot** and **Aligner**.
_Avoid_: front end (that word is the **Front End**'s), handler

**Mapping**:
Detecting which **FOUP** slots hold a wafer, slot by slot, as the **Load Port** door opens.
_Avoid_: scanning, slot check

**Mapping Sensor**:
The sensor on the **Load Port** door that gives one reading at a time — which slot it is on, whether there is a wafer, whether that wafer is cross-slotted — and keeps no record. All memory of the sweep is the **Program**'s.
_Avoid_: mapper (as a noun for the thing), scanner, vision system

**Slot Map**:
The `ARRAY[1..25] OF BOOL` a **Program** fills from the **Mapping Sensor**: element *n* is slot *n*. Written, never read back from the tool — a real **Tool** only knows what it has mapped.
_Avoid_: bitmap, slot table

**Cross-slotted** (wafer):
A wafer lying across two slots rather than sitting in one. It reads as material in both, is one wafer, and must stop the carrier being offered to the **Transfer Robot**.
_Avoid_: doubleslot (that is two wafers in one slot), tilted (that is a symptom)

**OHT**:
Overhead Hoist Transport: the vehicle on the overhead rail that delivers and removes **FOUPs** at the **Load Ports**.
_Avoid_: AMHS (that is the whole transport system), crane, shuttle

**E84 Handoff**:
The parallel I/O handshake (simplified subset of SEMI E84) between the **OHT** and a **Load Port** that decides when a **FOUP** may be set down or picked up. See `docs/e84-subset.md`.
_Avoid_: handshake (alone), transfer protocol

**Active side**:
The side of an **E84 Handoff** with the mechanism that moves — here the **OHT**. Scripted by the Cell, so the learner always faces the same behaviour.
_Avoid_: master, initiator

**Passive side**:
The side of an **E84 Handoff** that presents a place for the carrier — here the **Load Port**. This is the side the learner writes.
_Avoid_: slave, responder

**Request** (in a handshake):
What the passive side *wants* (`L_REQ`, `U_REQ`). Distinct from what it is *able* to do (`READY`, `HO_AVBL`): a port whose door is open still needs a **FOUP** delivered, it just cannot take one yet.
_Avoid_: demand, call

**Clamp**:
The pins that grip a **FOUP** on the **Load Port** shelf so the carrier cannot move. Must be home before the **Dock Plate** carries it anywhere.
_Avoid_: gripper (that is the OHT's), latch

**Dock Plate**:
The plate that carries a **FOUP** from the shelf in to seal against the port door. Its stroke is about 100 mm; docked is what makes the **FOUP** door reachable.
_Avoid_: advance, push plate, load plate

**Sequence Step**:
The number a **Program** keeps to say which part of a sequence it is in. Numbered 10, 20, 30 so a step can be inserted without renumbering.
_Avoid_: state (alone; `E10 State` is the machine's, not the Program's), phase

**Step Watchdog**:
A timer per **Sequence Step** that raises a fault when the step's confirming sensor does not arrive in time — the difference between a sequence that stops and one that walks into a jam.
_Avoid_: timeout (alone), step timer

**Invariant** (in a Test Case):
A check of the form "never *this*, while *that*" (`neverWhile`) over a window. The only shape that catches a Program doing the right things in the wrong order.
_Avoid_: ordering check, sequence assertion

**Slit Valve**:
The gate between the **EFEM**-side transfer area and the **Process Chamber**. It
opens onto a horizontal slit about 60 mm tall — a wafer passes through edge-on,
which is why the opening is wide and thin — and it is the only way in or out.
_Avoid_: door, gate valve

**Transfer Robot**:
The two-axis arm inside the **EFEM** that carries one wafer between the **Load
Port**, the **Aligner** and the **Process Chamber**. Two Servo axes, not a set of
stops: a bearing and an extension.
_Avoid_: robot (alone), handler, manipulator

**Robot Station**:
One place the **Transfer Robot** is taught to reach — `Home`, `LoadPort`,
`Aligner`, `Chamber`. A **Program** commands a station by name and the Cell
reports which station the arm is actually at.
_Avoid_: position, waypoint, location

**Servo Axis**:
One closed-loop motor holding a commanded position. The **Transfer Robot** has
two: `RobotTheta` (the bearing) and `RobotRadius` (the extension). A servo axis
reports where it *is*, which is not where it was told to go.
_Avoid_: joint, angle

**Blade**:
The flat End Effector at the end of the **Transfer Robot** that a wafer sits on.
_Avoid_: fork, paddle, end effector (that is the whole gripper)

**Vacuum Gripper**:
A pad that holds a wafer by pumping the volume between pad and wafer down to
vacuum. It grips the wafer's back face, so it can only pick from a face nothing
else is touching.
_Avoid_: suction cup, chuck (that is the **Aligner**'s)

**Vacuum Ok**:
The switch that says vacuum is being held *with a wafer on the blade*. Written
250 ms after the command and read back by the mechanism, so it is a fact and not
an intention — the difference between `VacuumCmd` and a gripped wafer.
_Avoid_: vacuum sensor, grip signal

**Aligner**:
The chuck that spins a wafer to find its **Notch** and rotates it to a fixed
angle before the wafer goes into the chamber.
_Avoid_: orienter, prealigner

**Notch**:
The small flat-or-V cut in a 300 mm wafer's edge that the **Aligner** looks for.
It is the only feature that says which way round the wafer is.
_Avoid_: flat (a 200 mm wafer has a flat, not a notch)

**Pick and Place**:
Taking a wafer from one place and setting it down in another. Each half is
confirmed by its own sensor: the grip by **Vacuum Ok**, the release by the
receiving station's presence switch.
_Avoid_: transfer (that is the whole job), move

**Blocked Move**:
A motion the mechanism refuses to start or continue because an **Interlock** is
not satisfied — here the arm into a shut **Slit Valve**. Real hardware would
crash; the simulator stalls the axis, raises its Tag and lets the **Program**
decide.
_Avoid_: jam (a jam is a stall with no cause the controller knows), collision

**E10 State**:
The equipment's state in the SEMI E10 vocabulary: Productive, Standby, Engineering, Scheduled Downtime, Unscheduled Downtime, Non-Scheduled.
_Avoid_: mode, status

**Recipe**:
A named preset of **Tag** setpoints selected through the **MES Panel**.
_Avoid_: config, profile

**MES Panel**:
The fake host that issues carrier-in, recipe-select and start-lot and reads the **E10 State**, all through **Tags**. Not SECS/GEM.
_Avoid_: host, SECS, MES (alone)

**Host**:
The computer outside the **Tool** that schedules it: it writes requests and reads reports, and owns nothing else. In this lab the **MES Panel** is the host, and it has no way to reach the **Station**.
_Avoid_: MES (as a synonym for the panel), server, backend

**Host Request**:
A **Tag** the host writes to ask for something — carrier-in, start lot, stop lot, a recipe, a mode. A level the host holds, not a message, and not a command the **Tool** may ignore.
_Avoid_: command (alone), order

**Start Permissive**:
The set of conditions under which a **Lot** may begin — carrier ready, host asked for this carrier, wafers match the **Recipe**, nothing faulted — kept in a **Tag** so the host can see which one is blocking.
_Avoid_: interlock (an interlock *prevents motion*; a permissive *allows a start*), enable

**Enumerated Tag** (enum):
An `INT` **Tag** carrying named values (`enum: ['Standby', 'Productive', …]`), so a **Program** compares state names instead of magic numbers. The member names share one namespace with each other and may not collide with a **Tag** name.
_Avoid_: constant, define, symbolic value

**Availability**:
Productive time divided by total time, which is the number the six **E10 State**s exist to make summable. A tool that reports two states at once cannot be summed, and one that reports the wrong state sums wrong.
_Avoid_: uptime, OEE (OEE is availability × performance × quality)

**Unscheduled Downtime**:
Time the **Tool** is down and did not plan to be — a fault, a crash, an **E-Stop**. Counts against **Availability**, and must never be booked as **Standby**.
_Avoid_: fault (a fault *causes* downtime), breakdown

**Scheduled Downtime**:
Time the **Tool** is down on purpose: maintenance, a setup, an engineering change. Booked as its own **E10 State**, not as **Standby**, or planned work inflates **Availability**.
_Avoid_: maintenance time, planned stop

**SCADA**:
Supervisory control and data acquisition: the tab that watches the **Tag Table** from above — an alarm banner with acknowledge, trends, event log and **E10 State** timeline. It reads Tags and keeps its own history; it commands nothing.
_Avoid_: HMI (HMI is the operator buttons and lamps)

**Alarm**:
A condition on a **Tag** worth an operator's attention, declared as data: tag, condition, **priority**, message. The supervisor evaluates it from Tag values; it is not a line of the **Program**.
_Avoid_: fault (a fault is the machine's own latch; an alarm is the supervisor's opinion about it), warning

**Alarm Priority**:
`critical`, `high` or `medium` — the order the banner and the alarm list sort by, so the loudest thing is always the one on screen.
_Avoid_: severity level, class

**Acknowledge**:
The operator's record that they have seen an alarm. It changes no **Tag** and fixes nothing: it silences the banner's blink and stops the alarm counting as unacknowledged.
_Avoid_: reset (reset clears a latch in the **Program**), clear

**Cleared**:
An alarm whose condition is no longer true. Its raise and clear both sit in the **Event Log**; it leaves the active list. This simulator drops an unacknowledged-clear rather than keeping it on screen.
_Avoid_: normal (the state of the Tag, not of the alarm)

**Trend Pen**:
One numeric **Tag** plotted over the last 60 s of **Sim Time**, with its own y-scale because two Tags rarely share a range. Two pens per chart.
_Avoid_: trace, channel

**Ring Buffer**:
Fixed-length history whose oldest **Sample** falls off once it is older than the window. Here 60 s of Sim Time, so the trend is a moving window that never grows.
_Avoid_: log, history file

**Sample Interval**:
100 ms of **Sim Time** between trend samples — ten a second, independent of the 10 ms **Scan** and of wall-clock time, so the trace is the same shape at 0.25× and at 8× speed.
_Avoid_: scan rate (that is the Program's period), poll rate

**Event Log**:
Time-stamped record of what the supervisor saw happen: alarm raised, acknowledged, cleared, and every **E10 State** change, stamped in **Sim Time**.
_Avoid_: alarm list (an active alarm is a state; an event is a fact that happened once)

**Analog Input**:
A **Tag** carrying a measured value as counts from an input card rather than as engineering units: `PressureRaw` is one. The card knows nothing about millibar.
_Avoid_: sensor value, raw signal (say which card it came from)

**Count**:
The integer an analog card produces. Here 0…27648 over 0…20 mA, which is a Siemens-style module. Counts are the card's language, not the process's.
_Avoid_: units, steps, digits

**Live Zero**:
The 4 mA a 4–20 mA transmitter draws at zero of its range, so the card reads 5530 counts, not 0, at zero pressure. It makes the scale an offset *and* a span, and it makes a broken wire (0 counts) distinguishable from a real zero.
_Avoid_: offset (an offset is one term of the scale; live zero is why it exists)

**Scaling**:
Converting counts to engineering units in the **Program**: `(REAL(PressureRaw) - 5530.0) * 10.0 / 22118.0`. The **PLC** does it, not the card and not the simulator — that is the point of the Lab.
_Avoid_: calibration (calibration is a physical adjustment), conversion

**Process Variable** (PV):
The measurement a loop regulates, in engineering units: `PressureMbar`. The `IN` of a **PID**.
_Avoid_: measurement (generic), feedback (feedback is the concept, the PV is the number)

**Setpoint** (SP):
The value the **Process Variable** should hold: `PressureSetpoint`. Same units as the PV, which is why a units error shows up as a loop that never settles.
_Avoid_: target, goal, recipe (a **Recipe** is a preset that contains a setpoint)

**PID**:
The three-term controller **Function Block**: proportional on the error, integral on the error over time, derivative on the *measurement*. Members `OUT`, `ERR`, `TERM_P`, `TERM_I`, `TERM_D`, `SAT`.
_Avoid_: controller (generic), regulator

**Proportional Band / Gain** (`KP`):
Output units per unit of error. Large gain is fast and abrupt; small gain is slow and leaves an **offset** that only the integral can remove.
_Avoid_: sensitivity, aggressiveness

**Integral Time** (`TI`):
Seconds in which the integral term repeats the proportional contribution. `TI := 0` disables the integral. On this plant it — not `KP` — governs **overshoot**.
_Avoid_: reset (the old panel word for it), I-time

**Derivative Time** (`TD`):
Seconds of look-ahead. It acts on the measurement, never on the error, so a setpoint change does not reach the valve as a spike.
_Avoid_: rate (a rate is what it computes, not what it is)

**Reverse Acting** (`REV`):
The loop's output falls as the measurement rises. A **Throttle Valve** is reverse acting: opening it lowers the pressure. The `PID` says so with `REV := TRUE` instead of a hidden minus sign in the gain.
_Avoid_: inverted, negative gain

**Bumpless Transfer**:
Handing a valve from manual to automatic without moving it: the **PID** parks its integral where the manual output already is, so the first automatic scan commands the same position.
_Avoid_: smooth transfer, no-bump (say how: the integral is parked)

**Anti-windup**:
Holding the integral inside the range the output can actually use, so a loop pinned at a limit comes off it on the next scan instead of winding for a minute. `SAT` reports that the loop is at a stop.
_Avoid_: integral clamp (that is the mechanism, anti-windup is the reason), saturation

**Throttle Valve**:
The butterfly between chamber and pump whose conductance falls with the square of its travel. The **PID**'s actuator, and the reason 100 % is a slow pumpdown and 30 % is a millibar.
_Avoid_: gate valve (**Slit Valve**), damper

**Pumpdown**:
The transient from rough vacuum to process pressure, `dp/dt = (Q − S·p)/V`. Its time constant is `V / S_eff`; it is what a **Program** must wait through before a loop is worth closing.
_Avoid_: evacuation, pump out

**Overshoot**:
Passing the **Setpoint** before settling. Graded by a ceiling **Test Case** because a chamber that overshoots etches a wafer at the wrong pressure for as long as it takes to come back.
_Avoid_: spike, excursion (an excursion is any departure, an overshoot passed the setpoint)

**Appendix: the measured tuning table** — for this plant, `KP := 60, TI := 2.0` settles inside ±0.015 mbar in 12.2 s with a 0.306 peak. Full table, and the mistakes each shape makes, in `docs/chamber-pressure.md`.

## Function block (FB)

A named piece of logic with its own memory, called from a Program. `TON` is a
function block: call it with `IN` and `PT`, read `Q` and `ET` back.

_Avoid_: "function", "subroutine", "method" — a function has no memory, a
function block does, and that difference is the whole point.

## Function block instance

One block's private copy of that memory. `DoorTimer : TON;` declares an
instance; two instances of `TON` never share an `ET`. Real PLCs call the
instance's memory a *background data block* or *instance DB*.

_Avoid_: "object", "timer variable", "block call".

## Instance member

A value read from an instance — `DoorTimer.Q`, `DoorTimer.ET`, `Parts.CV`.
Members are readable anywhere an expression is allowed; parameters are set only
in the call's parentheses.

## Scan period

The Sim Time one Scan covers: 10 ms here. Timers accumulate in Scan periods, so
the period is the time base for every block that measures time.

_Avoid_: "cycle time" (that is how long a Scan takes to run, which is different
from how much Sim Time it advances).

## Lab

One graded exercise: a briefing, the Tags it gives you, a starting Program, a
reference solution and a set of Test Cases. A Lab is data — no code is written
per Lab.

_Avoid_: "lesson", "exercise", "tutorial" — a Lab has a verdict.

## Test Case

One assertion about machine behaviour, expressed as steps: drive an input, let
Sim Time pass, check a Tag. A Lab's Cases are the specification the learner has
to meet, and they are written before the reference solution.

_Avoid_: "test" (that is what we write in code), "question".

## Autograder

The headless runner that executes every Test Case of a Lab against the learner's
Program on a fresh Station and reports the first failure with its Scan, Tag,
expected and actual value.

_Avoid_: "checker" (the checker reads types, the Autograder reads behaviour).

## Replay

Re-running a failing Test Case in the visible Cell at 0.25× speed, from Scan 0,
stopping where the Cell disagrees with the Case.

_Avoid_: "playback", "animation" — a Replay is an execution of the learner's own
Program, not a recording.

## Permissive

A condition that must be true before an action is allowed, and that is
re-checked on every Scan. Losing one mid-motion must stop the motion.

_Avoid_: "interlock" is the mechanism that enforces a permissive — the door
interlock enforces the robot-home permissive. Use each for its own job.

## Ladder diagram (LD)

A **Program** drawn as rungs between two rails: power flows from the left rail
through contacts that conduct or do not, and whatever it reaches is commanded.
Not a second programming language here — a picture of a boolean equation that is
lowered to Structured Text before it runs.

_Avoid_: "ladder logic language" (it is a front end: one Program, one scan
engine, one checker).

## Rung

One line of a ladder diagram, from the left rail to its output: the conditions in
series (AND), any parallel paths (OR), and one coil or block at the end.

_Avoid_: "line", "row" — a rung is the electrical unit, and a diagnostic names it
by number.

## Contact (NO / NC)

A condition that conducts on the value of one BOOL: normally open (`┤ ├`) while
it is TRUE, normally closed (`┤/├`) while it is FALSE. A contact reads a Tag or a
block's member (`DoorTimer.Q`); it never writes.

_Avoid_: "input" (a contact may read an output or a member), "switch".

## Coil

The output end of a rung. A plain coil `( )` writes the power that reached it on
every Scan; a set coil `(S)` writes TRUE and a reset coil `(R)` writes FALSE, and
only when powered — which is how a rung remembers.

_Avoid_: "output", "actuator" (the coil writes a Tag; what the Tag drives is the
Machine's business).

## Parallel branch

Two or more paths between the same two points, so the branch conducts when any
path conducts — the `OR` of a rung. Contacts in series within a path are `AND`.

_Avoid_: "OR block" (a branch is drawn, not called).

## Power flow

Whether power reaches each element of a rung in the Scan on screen: a reading of
the Tags and block members of that Scan, computed for the picture and never fed
back. Ladder editors light it so an operator can see which condition stopped a
rung.

_Avoid_: "current", "simulation" (nothing flows; it is a boolean read out).

## Lowering

Rewriting a ladder diagram as the Structured Text it pictures: series contacts
become `AND`, paths become `OR`, a coil becomes an assignment, a box becomes a
block call. Pure text out — the result goes through `compileProgram` and the one
scan engine, so nothing downstream can tell a rung from a line.

_Avoid_: "compiling the ladder" (the checker compiles; lowering only transcribes),
"transpiling" (there is no second language being produced).

## Box (FB in a rung)

A **Function block** sitting in a rung: the power flow on its left wires the
block's input parameter, and its `Q` (or `Q1`) carries power out of its right,
so a timer or counter can be one element of a logic chain. A `PID` cannot be a
box — an analog loop is a number, not a current.

_Avoid_: "block symbol" — it is a real instance, with a name that remembers
between Scans.

## Sandbox

The Cell with every Tag, the SCADA tab, the MES panel and the plant-fault table,
and nothing graded. Not a separate mode in code: a **Lab** whose `cases` is
empty, kept out of `LABS` so the CI rule does not grade it, and stored under its
own progress key so nothing done here counts towards a Lab's progress.

_Avoid_: "free play", "playground", "ungraded mode" — it is the same `Lab` shape.

## Plant fault

A failure of the machine, named by the **Tag** it is about and drawn from the
three kinds a **Test Case** can inject: `stuck-sensor`, `slow-valve`,
`vacuum-leak`. A fault changes what the **Mechanism** writes and nothing else —
the **Program** only ever finds out through Tags — and repairing it fixes the
machine without clearing anything the Program latched about it. One fault per
Tag at most.

_Avoid_: "bug", "error" (that is the Program's), "alarm" (that is the
**SCADA**'s record of a Tag crossing a condition).

## Share link

A URL whose hash carries a **Program** (`#p=<base64url of its UTF-8 text>`).
The hash never reaches a server, the link always opens the **Sandbox** so a
stranger's Program cannot land in anyone's Lab progress, and the hash is cleared
once applied so a later reload restores the learner's own edits rather than
re-applying the link over them.

_Avoid_: "permalink", "saved Program" — nothing is stored anywhere; the text is
in the link.
