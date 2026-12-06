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
A deliberately injected abnormal condition in a **Mechanism** or **Process Model** (stuck sensor, slow valve, vacuum leak).
_Avoid_: bug, error, failure mode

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

**OHT**:
Overhead Hoist Transport: the vehicle on the overhead rail that delivers and removes **FOUPs** at the **Load Ports**.
_Avoid_: AMHS (that is the whole transport system), crane, shuttle

**E84 Handoff**:
The parallel I/O handshake (simplified subset of SEMI E84) between the **OHT** and a **Load Port** that decides when a **FOUP** may be set down or picked up.
_Avoid_: handshake (alone), transfer protocol

**Slit Valve**:
The gate between the **EFEM**-side transfer area and the **Process Chamber**.
_Avoid_: door, gate valve

**E10 State**:
The equipment's state in the SEMI E10 vocabulary: Productive, Standby, Engineering, Scheduled Downtime, Unscheduled Downtime, Non-Scheduled.
_Avoid_: mode, status

**Recipe**:
A named preset of **Tag** setpoints selected through the **MES Panel**.
_Avoid_: config, profile

**MES Panel**:
The fake host that issues carrier-in, recipe-select and start-lot and reads the **E10 State**, all through **Tags**. Not SECS/GEM.
_Avoid_: host, SECS, MES (alone)

**SCADA**:
The supervisory tab: alarm banner with acknowledge, trends, event log and **E10 State** timeline.
_Avoid_: HMI (HMI is the operator buttons and lamps)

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
