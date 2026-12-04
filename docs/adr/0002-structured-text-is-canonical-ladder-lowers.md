# Structured Text is the canonical Program form; ladder lowers to it

One Program model, one checker, one scan engine. Ladder is a second Front End that produces the same checked Program as Structured Text, so a single set of oracles tests the runtime whichever language a learner writes in, and a ladder feature never needs a second engine.

## Considered Options

- Separate ladder interpreter: dropped, two engines drift as each gains features the other lacks.
- Transpile ST to JavaScript and eval: dropped, loses typed storage (INT vs REAL vs TIME) and makes Scan Snapshots and "which statement wrote this Tag" impossible.
