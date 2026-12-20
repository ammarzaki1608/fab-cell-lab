# 14: Fault injection and Lab 8: full tool bring-up

**What to build:** Faults (stuck sensor, slow valve, vacuum leak) can be injected per Mechanism. Lab 8 asks the learner to run the whole tool, from OHT delivery to a processed wafer back in the FOUP, and recover correctly from an injected Fault via the alarm.

**Blocked by:** 09 (Lab 4), 12 (Lab 7), 13 (SCADA tab)

**Status:** done

- [x] Station supports injecting and clearing Faults; Faults are deterministic on Sim Time
- [x] Lab 8 Test Cases run the full flow and inject at least three different Faults
- [x] Correct recovery requires an alarm, a safe state, operator acknowledge and resume
- [x] Reference solution passes; starting Program fails

## What shipped

- **Faults of the plant** — `PlantFault` in `src/station/mechanisms/types.ts`, re-exported from the
  Station: `stuck-sensor { tag, value }`, `slow-valve { tag, factor }`, `vacuum-leak { tag, sccm }`.
  `station.inject(fault)`, `station.repair(tag)`, `station.injections()`. One fault per Tag, applied
  from the next 1 ms substep, deterministic on Sim Time, cleared by `reset()`, re-pushed after
  `useFoup()`. `inject` throws on a Tag no Mechanism owns, and on a factor or leak rate that is not
  positive.
- **How each fault reaches the plant** — a `stuck-sensor` is applied in the Station's `io.write`, in
  front of every Mechanism, so no Mechanism has to cooperate with it and the machine keeps moving
  while the switch lies; a `slow-valve` rebuilds the Mechanism's own Motion Profile at
  `travelMs × factor` (same end stops, same seat switches, measured 729 ms → 2911 ms at factor 4);
  a `vacuum-leak` adds an sccm gas load to the chamber's pressure equation — 650 sccm is 0.206 mbar
  at full pump speed, an equilibrium the pump cannot beat. `Mechanism` gained `tags?` (ownership)
  and `inject?(faults)`; all five Mechanisms declare their Tags.
- **New Test Case steps** — `{ kind: 'inject', fault }` and `{ kind: 'repair', tag }`, handled in
  `grade.ts` and in the replay (`session.ts` applies both at once, with no Scan of waiting).
- **`src/station/lab/lab8.ts`** — Lab 8 "Fault injection and full tool bring-up": one sequencer for
  the whole tool (steps 0, 10…280, 900), every command dropped at the top of the Scan, eleven `TON`
  watchdogs (one per wait, presets from the measured travel times — a table in the docs), a PID for
  the recipe, a latched `ToolFault` wired to a new critical SCADA alarm (`tool-sequence-fault`), and
  a step 0 that resumes by reading the switches. Six new Tags in the Cell: `ToolStart`, `ToolStep`,
  `ToolFault`, `ToolDone`, `ProcessDone`, `WaferHome`.
- **The safe state has two exceptions, and both are tested** — `RobotStationCmd := RobotAtStation`
  and `VacuumCmd := VacuumOk`: "drop every command" is right for a valve and wrong for a gripper,
  because letting go of a wafer in the air latches `WaferLost`, and an arm sent home from the
  chamber blocks against the shutting slit valve. Only steps 80, 130 and 230 release.
- **Five Cases** — `full-route` (golden, 29.5 s of Sim Time: OHT, map 2 wafers, chamber, 0.3 mbar,
  wafer home, `ToolDone`), `stuck-dock-sensor` (alarm at 7.75 s), `slow-slit-valve` × 8 (alarm at
  9.39 s), `vacuum-leak` 650 sccm (alarm at 20.75 s, gas never admitted), and
  `gas-needs-a-running-pump`, a 32 s `neverWhile` across the whole route. Each fault Case checks the
  alarm, the safe state (`stays` a command FALSE), that **repair does not clear the alarm**
  (`stays ToolFault TRUE` after `repair`), that **acknowledge does** (`becomes ToolFault FALSE`),
  and that the run resumes and finishes (38.6 s / 38.6 s / 51.8 s).
- **`src/station/faults.test.ts`** — 10 tests: a stuck sensor lies while `DockPosition` still
  reaches 1, an unowned Tag throws, repair makes it honest, slow × 4 is 4.0 × the normal travel,
  a zero or negative factor throws, a leak leaves the pumpdown at 0.20–0.24 mbar where a healthy
  chamber reaches < 0.02, repair lets it pump, two identical runs give identical Snapshots, one
  fault per Tag, and `reset()` clears them.
- **`src/station/lab/lab8.test.ts`** — 13 tests: the reference passes (5/5), the starting Program
  fails every Case, the Cases inject all three fault kinds, and seven named mutations of the
  reference must each fail the Case that teaches them (no dock deadline, no latch, no acknowledge,
  an alarm that repair clears, a resume from step 10 instead of the switches, and the naive "arm
  home, vacuum off" safe state, which fails both the slow-valve and the leak Case). Plus three
  Cell-level tests: one wafer end to end, the alarm holding through repair and clearing only on
  acknowledge, and a replay applying an injected fault at once.
- **Docs** — new `docs/bring-up.md` (faults belong to the plant, the watchdog table with measured
  numbers, the structural safe state and its two exceptions, acknowledge ≠ repair, the resume
  decision, what is not modelled: no recovery from a lost wafer or a blocked arm, no mid-move
  recovery, buttons are levels, faults are never random, no fault panel in the UI yet);
  `docs/lab-authoring.md` gained the `inject` / `repair` rows and the per-Case `foup`; 9 GLOSSARY
  terms (Plant Fault, Stuck Sensor, Slow Valve, Vacuum Leak, Watchdog, Safe State, Acknowledge
  (operator), Resume, Bring-up); README leads with Lab 8.
- **Tests** — **422 tests in 29 files**, `tsc --noEmit` clean, `check:layers` OK.
- **Not done here** — a fault-injection panel in the browser is ticket 16's; the Lab 8 demo replay is
  ~30 s of Sim Time, so ~60 s at the 0.5× demo speed.
