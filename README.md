# Fab Cell Lab

An interactive 3D lab for learning PLC and SCADA programming on a simulated 300 mm semiconductor front-end tool.

Live: https://ammarzaki1608.github.io/fab-cell-lab/

> This is a simulator. It teaches control logic. It does not model wiring, hardware configuration, networks or real CPU timing — don't commission from it.

## What exists today

**Lab 1: EFEM door interlock.** Write Structured Text against a real Tag Table, run it on Sim Time with Scan history and forcing, then press **Run Autograder**: seven Test Cases each report pass or fail, and a failure names the Scan, the Tag, the expected and the actual value — with a Replay at 0.25× in the 3D Cell.

The engine behind it: typed Structured Text (BOOL/INT/DINT/REAL/TIME, arrays, IF/CASE/FOR/WHILE, inline Diagnostics), the nine standard function blocks with true instance semantics, deterministic Sim Time in a Web Worker, and Mechanisms that move on Motion Profiles.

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
