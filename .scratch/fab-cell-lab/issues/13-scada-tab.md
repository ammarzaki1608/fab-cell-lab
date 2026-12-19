# 13: SCADA tab: alarms, trends, event log, E10 timeline

**What to build:** A SCADA tab shows an alarm banner with acknowledge, two trend pens over the last 60 s of Sim Time, an event log of state changes and alarms, and the E10 State timeline.

**Blocked by:** 10 (Lab 5)

**Status:** done

- [x] Alarm definitions are data: Tag condition → priority and message; active/acknowledged/cleared states
- [x] Trend pens selectable from any numeric Tag, backed by a 60 s Sim Time ring buffer
- [x] Event log records alarms and E10 State changes with Sim Time stamps
- [x] E10 timeline shows state durations
- [x] SCADA reads only the Tag Table and alarm state; it never reaches into Mechanisms

## What shipped

- **`src/app/scada.ts`** — the supervisor, as pure functions over a `ScanSnapshot`. `ALARMS` is the catalogue (12 definitions: BOOL conditions plus one comparator, `PressureMbar > 9`); `record(state, snapshot, tags)` folds one Snapshot into alarms, the trend buffer, the event log and the E10 clock; `acknowledge(state, id | 'ALL', simTimeMs)` is a record and touches no Tag. A Snapshot whose Sim Time went backwards wipes the history, because a 60 s window across a reset is not history.
- **Alarm states** — `active-unacknowledged` / `active-acknowledged` / `cleared`, sorted critical → high → medium then oldest first. A Tag the Lab does not declare is absent, and absent is not faulted.
- **Trend ring buffer** — 60 s of Sim Time at one sample per 100 ms of Sim Time (600 samples), numbers only, aged by Sim Time rather than wall-clock. Two pens, each scaled to its own min/max in the window; any visible numeric Tag is selectable.
- **Event log** — edge-detected entries for alarm raised / acknowledged / cleared and every `E10State` change, stamped in Sim Time, newest first, last 200 kept.
- **E10 timeline** — time held per state accumulated from Sim Time, including the current state's time so far; names read from the Tag's own `enum`. States before Lab 5 have no timeline.
- **`src/app/SCADAPanel.tsx`** — the tab itself: alarm list with per-alarm and acknowledge-all buttons, pen pickers, SVG trend chart, E10 slice bar and table, event log. **`src/app/AlarmBanner.tsx`** — the strip over the 3D view: loudest alarm, count, `Acknowledge`, blinking while anything is unacknowledged; the scene pane became a column so the banner does not cover the machine.
- **`scripts/check-layers.mjs`** — the supervisor files (`MESPanel.tsx`, `SCADAPanel.tsx`, `AlarmBanner.tsx`, `scada.ts`) may not import the Station at runtime, the same rule ADR-0006 states for the host.
- **Verified in the built app under Lightpanda** (with `Worker` removed to force the inline session, since Lightpanda runs no worker timers): forcing `PumpFault` raises a critical banner, acknowledge moves it to `all acknowledged`, releasing the force clears it and the log reads ALARM → ACK → CLEAR; the Lab 7 reference at 8× fills both pens (PressureMbar 0.300, range 0.12 … 5.98 after the pumpdown); the Lab 5 reference produces E10 transitions logged with Sim Time and an 66.8 % / 33.2 % timeline.
- **Docs** — `docs/scada.md` (the three states, the buffer, the log, the timeline, what is not modelled: no horn, no shelving, an unacknowledged clear is dropped, no archive, ack is not persisted); 8 GLOSSARY terms (Alarm, Alarm Priority, Acknowledge, Cleared, Trend Pen, Ring Buffer, Sample Interval, Event Log); README.
- **Tests** — `src/app/scada.test.ts`, 19 tests: catalogue integrity against the Cell, raise once / ack / clear / re-raise, priority ordering, comparator alarm, the 100 ms sample interval, the 60 s window, numbers-only samples, the pen list, the reset wipe, E10 durations and shares, timeline events, and that nothing mutates the state it was given. **395 tests in 27 files.**
