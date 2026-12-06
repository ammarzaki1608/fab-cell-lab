# 02: Scan control and Scan Snapshot inspector

**What to build:** The learner can start, stop and reset the Station, change Sim Time speed from 0.25× to 8×, pause, step exactly one Scan, force an input Tag, and open any recent Scan Snapshot to see every Tag's value and which statement last wrote it.

**Blocked by:** 01 (Walking skeleton)

**Status:** done

- [x] Speed slider changes Sim Time rate; a Program's behaviour per Scan is identical at every speed
- [x] Pause + step advances exactly one Scan and updates the Tag panel and 3D view
- [x] Forcing an input Tag overrides the Mechanism's value until released, and is visibly marked as forced
- [x] Bounded Scan Snapshot history (at least the last 1000 Scans) is browsable; each Tag shows the statement that last wrote it
- [x] Determinism test: same Program and inputs produce identical Scan Snapshot histories across two runs
