# Spec: Fab Cell Lab — interactive 3D PLC & SCADA lab for a 300 mm semiconductor tool

Status: ready-for-agent

## Problem Statement

People learning PLC and SCADA programming, and engineers moving into semiconductor equipment roles, have no free, install-free way to program a believable fab tool. Browser PLC simulators are 2D ladder toys with no real controller model. 3D process simulators such as Factory I/O need a separate licensed soft-PLC or real hardware. Vendor environments (TIA Portal, Studio 5000) cost money and setup. None of them teaches the semiconductor side: FOUPs, load ports, the E84 handoff with overhead transport, wafer mapping, E10 equipment states. A learner can't see *why* a PLC behaves as it does, scan by scan, in a scene that looks like a real fab.

## Solution

A static web app that opens from a link. It shows one 300 mm front-end tool in convincing 3D: two Load Ports, an EFEM with a transfer robot and aligner, a Process Chamber behind a Slit Valve, and an OHT rail overhead delivering FOUPs. The learner writes IEC 61131-3 Structured Text (later ladder) against a real Tag Table. A deterministic Station runs it on Sim Time with a speed slider, and every Scan can be paused and inspected. Eight graded Labs, one per control primitive, are checked by an Autograder that reports the exact failing Scan. A mini-SCADA tab (alarms, trends, event log, E10 timeline) and a fake MES Panel complete the supervisory and host layers. A banner on the landing screen says plainly that it is a simulator: good for logic, not for commissioning.

## User Stories

### Learner — getting started
1. As a learner, I want the lab to open from a link with no install or account, so that I can start in seconds on any machine.
2. As a learner, I want a clear statement of what the simulator does and does not model, so that I know what transfers to real equipment.
3. As a learner, I want to see the whole Cell in 3D at real-world scale, so that I can relate it to a tool I've seen or will see in a fab.
4. As a learner, I want operator, maintenance and overview camera presets, so that I can find the Mechanism I'm programming without fiddling with controls.
5. As a learner, I want each Tag shown as a label next to its Mechanism, so that I connect a name in my Program to a physical thing.
6. As a learner, I want my Lab progress kept when I close the tab, so that I can continue later.

### Learner — programming
7. As a learner, I want to write Structured Text in an editor with syntax highlighting, so that it feels like a real PLC IDE.
8. As a learner, I want Diagnostics underlined at the exact location as I type, so that I fix mistakes before running.
9. As a learner, I want typed Tags (BOOL, INT, DINT, REAL, TIME, arrays), so that I learn the type discipline real controllers enforce.
10. As a learner, I want the standard function blocks (TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD, SR, RS) with instance semantics, so that I use the same building blocks as on a real PLC.
11. As a learner, I want IF, CASE, FOR and WHILE, so that I can write state machines and loop over FOUP slots.
12. As a learner, I want to write in ladder and have it run on the same engine, so that I can learn both notations.
13. As a learner, I want a PID function block, so that I can close a loop on chamber pressure.

### Learner — running and understanding
14. As a learner, I want to start, stop and reset the Station, so that I control when my Program runs.
15. As a learner, I want a Sim Time speed slider from 0.25× to 8×, so that I can slow down timers to watch them and speed through waits.
16. As a learner, I want to pause and step one Scan at a time, so that I see input latch, execute, output write happen in order.
17. As a learner, I want to inspect the Scan Snapshot of any recent Scan, including which statement last wrote each Tag, so that I can debug "why is this output on?".
18. As a learner, I want to force an input Tag by hand, so that I can test my logic without waiting for the Cell.
19. As a learner, I want Mechanisms to move with weight (damped cylinder end-stops, S-curve robot moves), so that the Cell looks real and I can judge timing by eye.
20. As a learner, I want to see a FOUP lowered by the OHT, clamped, its door opened and its slots mapped, so that I understand the load sequence physically.
21. As a learner, I want to see the transfer robot pick a wafer, pass it through the aligner and place it in the chamber through the Slit Valve, so that I understand the wafer path.
22. As a learner, I want chamber pressure to fall over time when the pump runs, so that analog scaling and PID feel physical.

### Learner — Labs
23. As a learner, I want eight Labs in a fixed order, each teaching one primitive, so that I build skills progressively.
24. As a learner, I want each Lab to open with a short briefing, the Tags I may use, and a starting Program, so that I know the task and its boundary.
25. As a learner, I want to run the Autograder and see each Test Case pass or fail, so that I know when I'm done.
26. As a learner, I want a failing Test Case to tell me the Scan number, the Tag and the expected vs actual value, so that I can find my bug.
27. As a learner, I want to replay a failing Test Case visually in the 3D Cell, so that I can see what went wrong.
28. As a learner, I want Lab 1 to be the EFEM door interlock, so that I start with discrete I/O and safety.
29. As a learner, I want Lab 2 to be the E84 Handoff with the OHT, so that I program the supply-chain joint of the tool.
30. As a learner, I want Lab 3 to be the Load Port dock/clamp/door sequence, so that I write my first timed sequence.
31. As a learner, I want Lab 4 to be FOUP Mapping, so that I handle arrays and a handshake.
32. As a learner, I want Lab 5 to be the E10 State machine driven by the MES Panel, so that I learn equipment states.
33. As a learner, I want Lab 6 to be the Slit Valve and robot transfer sequence with timeouts, so that I combine timers and interlocks.
34. As a learner, I want Lab 7 to be chamber pressure scaling and PID, so that I learn analog control.
35. As a learner, I want Lab 8 to be a full bring-up with an injected Fault and alarm recovery, so that I prove I can run the whole tool.
36. As a learner, I want a Sandbox with the whole Cell and no grading, so that I can experiment after the Labs.
37. As a learner, I want to share my Sandbox Program as a link, so that I can show someone my work.

### Learner — SCADA and host
38. As a learner, I want an alarm banner with acknowledge, so that I learn alarm handling.
39. As a learner, I want trends of any two Tags over the last 60 s of Sim Time, so that I can see pressure curves and counts.
40. As a learner, I want an event log of state changes and alarms, so that I can reconstruct what happened.
41. As a learner, I want an E10 State timeline, so that I can see utilisation like a fab does.
42. As a learner, I want an MES Panel that issues carrier-in, recipe-select and start-lot, so that I understand how the host drives the tool.
43. As a learner, I want Recipe selection to change Tag setpoints, so that I see host data reach the controller.

### Portfolio owner / future training provider
44. As the author, I want the app hosted on GitHub Pages under my account, so that the link on my CV always works.
45. As the author, I want every Lab gradable headless in a test run, so that I know a refactor didn't break a Lab.
46. As the author, I want to add a new Lab as data (briefing, starting Program, Test Cases) without touching the engine, so that content scales.
47. As the author, I want the Station independent of the renderer, so that a future back-end assembly Cell reuses the engine.
48. As a future training provider, I want the Station deterministic, so that two learners' identical Programs get identical results.

## Implementation Decisions

- **Station (deep module, the single seam — ADR-0001).** Headless and deterministic (ADR-0003). Interface: load a Cell configuration and Program text, get back the checked Program or Diagnostics; write/force/read Tags; advance by N Scans or by a Sim Time duration; read Scan Snapshots from a bounded history; inject and clear Faults; reset. Runs in a Web Worker in the app, and in-process under the test runner.
- **Tag Table.** Every Tag has a name, IEC type, direction (input / output / memory) and owner. Mechanisms write input Tags and read output Tags; nothing else crosses between Program and Cell.
- **PLC model (ADR-0002).** Structured Text Front End → checker → checked Program → scan engine with typed storage. Subset of IEC 61131-3: elementary types incl. TIME, arrays, IF/CASE/FOR/WHILE, standard FBs, a PID FB, user FBs later. Ladder Front End lowers to the same Program. Tasks: one cyclic task by default, scan period configurable (default 10 ms Sim Time).
- **Scan order.** Each Scan: latch input Tags from Mechanisms → execute Program → publish output Tags to Mechanisms → step Mechanisms and Process Models for one scan period. Mechanisms step internally at a fixed 1 kHz; the renderer interpolates between published states.
- **Cell model.** Mechanisms: OHT vehicle + hoist, Load Port (clamp, dock, door, carrier-present, placement sensors, mapping sensor), EFEM door, Transfer Robot (2-axis + gripper vacuum), Aligner, Slit Valve, chamber pump + pressure Process Model, signal tower. Each Mechanism declares its Tags and its Motion Profile; Faults are per Mechanism.
- **E84 Handoff.** Simplified subset: active side VALID, CS_0, TR_REQ, BUSY, COMPT; passive side L_REQ, U_REQ, READY, HO_AVBL, ES; with handoff timeouts. Documented as a teaching subset, not compliant.
- **E10 States.** The six SEMI E10 states as an enumerated Tag driven by the learner's Program; the MES Panel and SCADA timeline read it.
- **Lab definition (data).** Briefing, allowed Tags, starting Program, Cell configuration, Test Cases. A Test Case is a sequence of steps: write/force Tag, advance Sim Time or Scans, wait-until (with timeout), assert Tag (equals / within tolerance / became true within). Failure reports Scan number, Tag, expected, actual.
- **App shell.** Vite + React + react-three-fiber, Zustand for UI state, CodeMirror for the editor, static build to GitHub Pages (ADR-0005). Progress in localStorage; Sandbox Program shared via URL hash.
- **Rendering (ADR-0004).** Small internal kit (aluminium extrusion frame, sheet-metal panels, polycarbonate windows, cable trunking, decals, screen texture), one PBR material library, environment lighting with ACES tone mapping and contact shadows, real-world metre scale, three camera presets.
- **SCADA.** Alarm definitions (Tag condition → priority, message), acknowledge, 60 s Sim Time ring buffer for two trend pens, event log, E10 timeline. Reads the Tag Table only.
- **MES Panel (ADR-0006).** Writes host request Tags and reads E10 State; Recipes are named Tag setpoint presets.
- **Layering.** Station has no imports from React, three.js or the DOM; enforced by a dependency rule in CI.

## Testing Decisions

- **One seam: the Station.** Tests load a Program and a Cell, drive Tags and Sim Time, and assert Tags or Diagnostics. They never inspect parser internals, AST shape or three.js objects. A test that breaks on a refactor that preserves behaviour is a bad test.
- **Front End tests** go through the same seam: Program text in, Diagnostics (location + message) or a running Program out.
- **Function block tests** assert IEC timing behaviour through Tags on Sim Time (e.g. TON output rises on the first Scan at or after PT).
- **Every Lab ships a reference solution**; CI runs each Lab's Test Cases against its reference solution (must pass) and its starting Program (must fail). This is the regression net for both engine and content.
- **Determinism test:** the same Program and inputs produce byte-identical Scan Snapshot histories across two runs.
- **Page-level smoke** (Playwright): app loads, Lab 1 reference solution passes in the UI, the 3D canvas renders without errors. No unit tests on renderer components.
- **Oracles:** where behaviour is in doubt, compare against OpenPLC/MATIEC output for the same ST; they are oracles, not the specification.
- Prior art: none in this repo yet (greenfield). Open-Industry-Project's PLC tests are the external reference for the shape.

## Out of Scope

- Physics engine / rigid-body simulation (ADR-0004).
- Real SECS-II / HSMS / GEM messaging (ADR-0006).
- Accounts, cohorts, server-side storage, instructor dashboards (ADR-0005).
- Connecting to real PLCs, OPC UA, Modbus, or vendor soft-PLCs.
- Vendor dialects (Siemens SCL, Rockwell), FBD, SFC, IL.
- Full SEMI E84/E87 compliance; certification of any kind.
- A second Cell (back-end assembly, facility UPW/chemical skids) — a later Cell on the same Station.
- Mobile-first editing (it must open and render on a phone; programming targets desktop).
- Historian export beyond the 60 s ring buffer.

## Further Notes

- Landing-screen banner text, verbatim intent: "This is a simulator. It teaches control logic. It does not model wiring, hardware configuration, networks or real CPU timing — don't commission from it."
- Reference architecture: Open-Industry-Project `docs/architecture.md` (TypeScript core, PLC scan interleaved in a worker on Sim Time, part behaviour behind a context seam).
- Market gap confirmed Nov 2026: browser simulators (TryPLC, ControlByte Virtual PLC Sim, PLC Fiddle) are 2D; Factory I/O is 3D but needs an external PLC; none is semiconductor-specific.
