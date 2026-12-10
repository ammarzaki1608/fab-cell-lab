# Fab Cell Lab

An interactive 3D lab for learning PLC and SCADA programming on a simulated 300 mm semiconductor front-end tool.

Live: https://ammarzaki1608.github.io/fab-cell-lab/

> This is a simulator. It teaches control logic. It does not model wiring, hardware configuration, networks or real CPU timing — don't commission from it.

## What exists today

**Lab 3: load port sequence.** The carrier is on the shelf and clamped by nothing. Clamp it, dock it against the port door, open it — and reverse every bit of that to unload. You write this as a `CASE` step machine with a confirming sensor and a 3 s watchdog per step, in the shape real equipment uses. Six Test Cases: the ordered load, an interlock on the dock, a step that jams and must fault, the reverse unload, no carrier no motion, and an emergency stop that clears the step rather than pausing it. The reasoning — including the real bug the reference had — is in `docs/sequence-logic.md`.

**Lab 2: E84 handoff with the OHT.** An overhead vehicle rides a rail, stops over the load port and lowers a 300 mm FOUP on its hoist. You write the passive side of a simplified SEMI E84 handshake — `L_REQ`, `U_REQ`, `READY`, `HO_AVBL` — against a vehicle that plays the active side and will not move a carrier on your say-so. Six Test Cases: the normal load, the request that must drop on `COMPT`, a missing permissive, the unload, the door that must stay shut, and an emergency stop mid-handoff. How the handshake works, and what this subset is *not*: `docs/e84-subset.md`.

**Lab 1: EFEM door interlock.** Write Structured Text against a real Tag Table, run it on Sim Time with Scan history and forcing, then press **Run Autograder**: seven Test Cases each report pass or fail, and a failure names the Scan, the Tag, the expected and the actual value — with a Replay at 0.25× in the 3D Cell.

![Front and side elevation of the Cell, generated from the same geometry data the renderer uses](docs/cell-drawing.svg)

The engine behind it: three pneumatic actuators (door, clamp, dock plate) on damped Motion Profiles with truthful seat sensors; the E84 active side as a scripted Mechanism with an S-curve rail move and a 1 ms-substep hoist; typed Structured Text (BOOL/INT/DINT/REAL/TIME, arrays, IF/CASE/FOR/WHILE, inline Diagnostics), the nine standard function blocks with true instance semantics, deterministic Sim Time in a Web Worker, and Mechanisms that move on Motion Profiles.

## The Cell

Real dimensions (a 300 mm FOUP, a 900 mm load-port shelf), one shared PBR material library, ACES tone mapping, contact shadows, and three camera presets — Operator, Maintenance, Overview — on keys 1/2/3, with `L` for the Tag labels. Geometry is data (`src/app/scene/parts.ts`), so it is tested rather than eyeballed; `npm run draw:cell` draws the elevations above from it. Details and honest limits in `docs/scene-kit.md`.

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
