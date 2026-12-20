# Fab Cell Lab

An interactive 3D lab for learning PLC and SCADA programming on a simulated 300 mm semiconductor front-end tool.

Live: https://ammarzaki1608.github.io/fab-cell-lab/

**Just looking?** Open the link, pick a Lab, and press **Watch the reference run**. It loads the
worked solution and plays the Lab's first Test Case through the 3D Cell at half speed — an arm
carrying a wafer through a slit valve, an overhead vehicle setting a carrier down, a tool coming
up in Standby — with the Structured Text that drives it in the editor beside it.

> This is a simulator. It teaches control logic. It does not model wiring, hardware configuration, networks or real CPU timing — don't commission from it.

## What exists today

**Lab 8: fault injection and full tool bring-up.** The capstone. One wafer, the whole route — OHT
delivery, clamp, dock, open, map, pick, align, slit valve, pump down, PID recipe, pick out, back
into the carrier, carrier back to the OHT — written as *one* sequencer, and then three faults of the
plant injected into it: a dock switch that never closes (`stuck-sensor`), a slit valve eight times
slow (`slow-valve`), and a chamber that will not pump below the recipe (`vacuum-leak`, 650 sccm).
None of them is visible to the Program directly: it sees only a switch that disagrees or a wait that
runs out, which is why every wait carries a watchdog. A fault latches an alarm, drops the tool into a
safe state where nothing is commanded — except the gripper, which holds what it is holding — waits
for the operator's acknowledge (repairing the machine does not clear it), and resumes by *reading
the switches* instead of remembering where it was. Five Test Cases, and they prove they can fail:
the Lab's own tests break the reference seven ways — no deadline, no latch, no acknowledge, an alarm
that repair clears, a resume that starts the route over, a "safe state" that drops the wafer in the
air — and each must fail the Case that teaches it. Faults, safe state, resume and what is not
modelled: `docs/bring-up.md`.

**A SCADA tab beside the Tags.** The supervisor's window: an alarm banner that stays on screen over the Cell, an alarm catalogue kept as data (tag condition → priority → message) with acknowledge — a record, not a repair — two trend pens over the last 60 s of *Sim Time* from a 100 ms ring buffer, an event log stamped in Sim Time, and the E10 state timeline with the time held in each state. It reads the Tag Table and nothing else, which `npm run check:layers` enforces. The model, the sampling and the honest limits: `docs/scada.md`.

**A Sandbox, a fault table and a share link.** After the Labs, the picker offers the **Sandbox**:
the whole Cell — every Tag, the SCADA tab, the MES panel, the plant-fault table — with nothing
graded, starting from the Program Lab 8 finished with and writing to its own progress key so
nothing done there counts towards a Lab. Under the editor, the operator's **plant-fault table**
injects six faults of the machine by hand (a dock switch that never closes, a vacuum switch stuck
on, a slit valve 8× slow, a chamber leak at 650 sccm) — each proved by a test to actually do
something to the Cell, and each repaired without clearing what the Program latched about it.
**Copy link** puts the Program in the URL hash (`#p=…`, UTF-8 base64url, never sent to a server);
opening it lands in the Sandbox with the Program loaded, wins over saved Sandbox progress once,
clears the hash, and leaves every Lab untouched. Encoding, the fault catalogue and what the
browser check proved: `docs/sandbox-and-share.md`.

**Ladder, lowered to the same Program.** Lab 1 — the door interlock — also opens as rungs: NO/NC
contacts in series, parallel branches, plain, set and reset coils, and function-block boxes that pass
power out of their `Q`. The rungs are not a second language: they **lower** to Structured Text (series
is `AND`, a branch is `OR`, a set coil is an `IF ... := TRUE`, a box is a call whose `Q` carries on),
and that text goes through the one checker, the one scan engine and the one Autograder — nothing
downstream can tell a rung from a line. While the Program runs, each rung lights the power flow of the
Scan on screen, so the first dark contact is the condition that stopped it. A rung is a boolean
equation and that is why only one Lab has one: the rest of the course is a `CASE` over a step number,
and no rung means "step 40 waits for the dock". Lowering rules, refusal messages and what the editor
does with an added contact: `docs/ladder.md`.

**Lab 7: chamber pressure and a PID loop.** The first analog Lab. The chamber pumps down on a Process Model — gas in at 300 sccm, a 40 L/s pump, a throttle whose conductance falls with the square of its travel — and the PLC sees none of it: `PressureRaw` is 5530…27648 **counts** of a 4–20 mA manometer, a live zero where 4 mA means zero millibar, so the scale is an offset *and* a span. You scale it, then close a `PID` on the reverse-acting throttle and hold 0.3 mbar inside the recipe window: pump down past the setpoint, pre-position the valve in manual, hand it to the loop bumplessly, latch a pump fault. Five Test Cases grade a wrong scale, a forgotten live zero, a direct-acting loop that runs away, a proportional-only loop that stops short, a loop tuned hard enough to overshoot the ceiling, gas admitted before the pump is running, and a fault handler that acts but never reports. The dial on the operator panel is wired to *your* `PressureMbar`, so a wrong scale is something you can see. The plant, the card, the block and the measured tuning table: `docs/chamber-pressure.md`.

**Lab 6: wafer transfer through the slit valve.** Everything before this moved a *carrier*. This moves a **wafer**: out of the FOUP, onto the aligner chuck, through the slit valve into the process chamber, and back. The robot is two servo axes (`RobotTheta`, `RobotRadius`) rather than a set of stops, and the whole Lab turns on one sensor — `VacuumOk` is a switch that reads vacuum 250 ms after `VacuumCmd`, so a Program that moves on the command carries an empty blade and does not find out until the chamber is already wrong. You write the step machine, the slit-valve interlock (`RobotBlocked` if you command the chamber through a shut gate), the aligner hand-off and a watchdog per grip; a lost vacuum mid-move raises `WaferLost` and latches an alarm. Five Test Cases, and the 3D arm, chuck, gate and wafer are drawn from the Tags alone, so a paused Scan draws exactly what your logic left behind. Why the switch is not the command, and what a transfer really costs: `docs/wafer-transfer.md`.

**Lab 5: E10 state and the host interface.** Every Lab before this one answers a question about a mechanism. This one answers the question a fab asks of every tool on the floor, continuously: is it making wafers, and if not, why not? You write the SEMI E10 state machine — six states, one enumerated Tag, one `CASE`, and one place that sets the state, because a tool with two writers reads as healthy while it is faulted and the availability report built on it is a lie. A fake **MES Panel** — the host, a different computer that can only write requests and read reports — issues carrier-in, recipe-select, start-lot and mode changes, and shows the state back: `Standby` on a scheduled tool, `Productive` on a lot with a mapped carrier, `UnscheduledDowntime` on an E-stop that nobody has reset, `ScheduledDowntime` in maintenance. Eight Test Cases cover the transitions that matter, the edge-versus-level trap of a host command, a recipe that must not be re-downloaded mid-lot, and a permissive that refuses a carrier the host never asked for. States, enums and the accounting behind them: `docs/e10-states.md`.

**Lab 4: FOUP mapping.** The carrier is open and nobody knows what is in it. A mapping sensor on the port door sweeps the 25 slots as the door opens, reporting one slot at a time — and remembering none of it — so you write the memory: an `ARRAY[1..25] OF BOOL` cleared by a `FOR` loop, filled from the sensor, plus a wafer count and a cross-slot flag. Five Test Cases: a full carrier, a sparse one, an empty one (a complete map of nothing is a good load), a cross-slotted wafer that must stop the carrier being offered to the robot, and a second carrier that must not inherit the first one's map. The wafers are drawn inside a translucent FOUP either way; your map decides only how they look — so a wrong map is something you can see. Arrays, loop hazards and the two mistakes that cost the most in a real cell: `docs/arrays-and-loops.md`.

**Lab 3: load port sequence.** The carrier is on the shelf and clamped by nothing. Clamp it, dock it against the port door, open it — and reverse every bit of that to unload. You write this as a `CASE` step machine with a confirming sensor and a 3 s watchdog per step, in the shape real equipment uses. Six Test Cases: the ordered load, an interlock on the dock, a step that jams and must fault, the reverse unload, no carrier no motion, and an emergency stop that clears the step rather than pausing it. The reasoning — including the real bug the reference had — is in `docs/sequence-logic.md`.

**Lab 2: E84 handoff with the OHT.** An overhead vehicle rides a rail, stops over the load port and lowers a 300 mm FOUP on its hoist. You write the passive side of a simplified SEMI E84 handshake — `L_REQ`, `U_REQ`, `READY`, `HO_AVBL` — against a vehicle that plays the active side and will not move a carrier on your say-so. Six Test Cases: the normal load, the request that must drop on `COMPT`, a missing permissive, the unload, the door that must stay shut, and an emergency stop mid-handoff. How the handshake works, and what this subset is *not*: `docs/e84-subset.md`.

**Lab 1: EFEM door interlock.** Write Structured Text against a real Tag Table, run it on Sim Time with Scan history and forcing, then press **Run Autograder**: seven Test Cases each report pass or fail, and a failure names the Scan, the Tag, the expected and the actual value — with a Replay at 0.25× in the 3D Cell.

![Front and side elevation of the Cell, generated from the same geometry data the renderer uses](docs/cell-drawing.svg)

The engine behind it: four pneumatic actuators (door, clamp, dock plate, slit valve), a two-axis transfer robot with a vacuum gripper and an aligner, on damped Motion Profiles with truthful seat sensors, a mapping sensor that reads one slot per Scan, true IEC array bounds (`ARRAY[1..25]`, and slot 0 is a fault); the E84 active side as a scripted Mechanism with an S-curve rail move and a 1 ms-substep hoist; typed Structured Text (BOOL/INT/DINT/REAL/TIME, arrays, enumerated Tags, IF/CASE/FOR/WHILE, inline Diagnostics), the nine standard function blocks with true instance semantics — including a `PID` with anti-windup, derivative on measurement and bumpless manual transfer — a first-order vacuum plant behind a live-zero analog card, deterministic Sim Time in a Web Worker, and Mechanisms that move on Motion Profiles.

## The Cell

Real dimensions (a 300 mm FOUP, a 900 mm load-port shelf, a 60 mm slit), one shared PBR material library, ACES tone mapping, contact shadows, an EFEM view window you can watch a wafer travel behind, and three camera presets — Operator, Maintenance, Overview — on keys 1/2/3, with `L` for the Tag labels. Geometry is data (`src/app/scene/parts.ts`), so it is tested rather than eyeballed; `npm run draw:cell` draws the elevations above from it. Details and honest limits in `docs/scene-kit.md`.

## Architecture

- `src/station/` — the **Station**: headless, deterministic, the only test seam (ADR-0001). A Tag Table, a Structured Text front end (lexer → parser → checker), a scan engine, and Mechanisms that move on **Sim Time** via Motion Profiles.
- `src/app/` — the React + three.js shell and the worker that drives the Station.

Rules that CI enforces: `src/station` may not import React, three.js or the DOM (ADR-0001), and every test drives the Station through its public interface.

## Adding a Lab

A Lab is data: briefing, allowed Tags, starting Program, reference solution and Test Cases. No code is written per Lab. See `docs/lab-authoring.md`.

CI refuses a Lab whose reference does not pass, or whose starting Program does not fail — the same rule a learner is graded by.

## Development

```sh
npm install
npm run dev          # http://localhost:5173/fab-cell-lab/
npm test             # engine, labs, session, UI logic
npm run check:layers # ADR-0001: src/station stays headless
npm run build
```
