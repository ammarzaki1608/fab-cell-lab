# 09: Lab 4: FOUP Mapping

**What to build:** As the Load Port door opens, a mapping sensor passes the 25 slots. The learner records which slots hold a wafer into an array Tag and flags double-slotted or cross-slotted wafers.

**Blocked by:** 08 (Lab 3)

**Status:** done

- [x] FOUP has a configurable slot map per Test Case; mapping sensor produces per-slot readings while the door moves
- [x] Learner fills an ARRAY[1..25] map Tag and a map-complete flag
- [x] Test Cases include full, empty, sparse and one cross-slotted FOUP
- [x] Mapped wafers are visibly distinguished in 3D after mapping

## What shipped

- **Engine prerequisite:** real IEC array bounds. `TagDecl.arrayFrom` (default 0) gives `SlotMap` a genuine `ARRAY[1..25]`; the bounds-check messages now read "which runs from 1 to 25", and a write to slot 0 faults instead of silently filling slot 1. 11 tests in `arrayTags.test.ts`.
- **Mechanism:** `foupMapper` (`src/station/mechanisms/foupMapper.ts`) sidebar sensor — one slot per reading, sweeping with `DoorPosition`, silent unless the carrier is docked and the door is moving, `MapSweepDone` at 99.5 % of travel. It has no memory, which is the Lab.
- **Per-Case carriers:** `FoupContent { slots, skewed }`, `withFoup(cell, content)`, `Station.useFoup()`, `LabCase.foup`, and a new `foup` Test-Case step so a Case can swap the carrier mid-run (the OHT takes one away and brings another — the Case that catches a Program which never clears its map).
- **Lab 4:** `src/station/lab/lab4.ts`, 5 Cases — full, sparse, empty, cross-slotted, and remap-after-swap. Reference passes 5/5, starting Program fails 4/5 (and the one it passes is the empty carrier, which is exactly why that Case is in the set).
- **Grader fix found by this Lab:** a runtime fault inside a `becomes`/`stays` window used to be reported as "it never happened within N ms", hiding the line number that caused it. Every window now reports the fault itself.
- **Replay fix:** replay `set` steps now `force`, like the Grader, so what the learner watches is what was graded; and a replay restores the Case's own carrier.
- **Scene:** the FOUP is moulded polycarbonate and translucent (it is in reality). 25 discs on the real 10 mm slot pitch, drawn whether or not the Program has mapped them; the map decides only the material (`wafer` → `waferMapped`), so a learner debugs a map by looking at the carrier. A cross-slotted wafer is tipped 6°.
- **Docs:** `docs/arrays-and-loops.md`.
