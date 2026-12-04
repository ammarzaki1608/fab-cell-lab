# Fab Cell Lab

An interactive 3D lab for learning PLC and SCADA programming on a simulated 300 mm semiconductor front-end tool.

Live: https://ammarzaki1608.github.io/fab-cell-lab/

> This is a simulator. It teaches control logic. It does not model wiring, hardware configuration, networks or real CPU timing — don't commission from it.

## What exists today

Ticket 01, the walking skeleton: a load port door driven by Structured Text, running in a Web Worker on Sim Time, with a Tag panel and a Scan counter.

## Architecture

- `src/station/` — the **Station**: headless, deterministic, the only test seam (ADR-0001). A Tag Table, a Structured Text front end (lexer → parser → checker), a scan engine, and Mechanisms that move on **Sim Time** via Motion Profiles.
- `src/app/` — the React + three.js shell and the worker that drives the Station.

Rules that CI enforces: `src/station` may not import React, three.js or the DOM (ADR-0001), and every test drives the Station through its public interface.

## Adding a Lab

A Lab is data: briefing, allowed Tags, starting Program, Cell configuration and Test Cases. See `.scratch/fab-cell-lab/spec.md`.

## Development

```sh
npm install
npm run dev          # http://localhost:5173/fab-cell-lab/
npm test
npm run check:layers
npm run build
```
