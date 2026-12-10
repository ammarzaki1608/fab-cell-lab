# 10: Lab 5: E10 State machine and MES Panel

**What to build:** An MES Panel lets the host issue carrier-in, recipe-select and start-lot, and shows the equipment's E10 State. The learner writes the E10 State machine that reacts to host requests and equipment conditions. Recipes are named presets of Tag setpoints.

**Blocked by:** 03 (Typed Structured Text with inline Diagnostics), 05 (Autograder and Lab 1)

**Status:** done

- [x] MES Panel writes host request Tags and reads the E10 State Tag only (no direct Station access)
- [x] E10 State is an enumerated Tag with the six SEMI E10 states
- [x] Recipe selection writes its setpoint preset to Tags
- [x] Lab 5 Test Cases cover Standby→Productive on start-lot, Productive→Standby on completion, and Unscheduled Downtime on a fault Tag
- [x] Works without any 3D Mechanism work beyond ticket 01

## What shipped

**The language grew enumerations.** `TagDecl.enum` declares the named values of an INT Tag; the checker resolves member names to their number anywhere a value is allowed — assignment, comparison, and `CASE` labels (`CASE E10State OF Standby:`). Loading refuses two enums that claim one name, a Tag that has a member's name, and a misspelt member (the message names the nearest one and the Tag it belongs to). `parser.ts` accepts a name as a CASE label and stops a branch body when the next label starts; `ast.ts` gains `CaseLabel`; the typed CASE keeps `labels: number[]`, so `execute.ts` did not change.

**Ten new Tags on the shared Cell** (`cells/efem.ts`): the host's six requests (`HostScheduled`, `HostCarrierIn`, `HostStartLot`, `HostStopLot`, `HostRecipe`, `HostMode` — an enum with a `Mode` suffix, because members share one namespace), `ResetBtn`, and the tool's report (`E10State`, `RecipeLoaded`, `ProcessTime`, `WaferTarget`, `LotActive`, `LotsDone`, `Faulted`, `StartPermissive`). The six E10 states are numbered in SEMI E10 order from 0.

**Lab 5** (`lab/lab5.ts`): the load sequence and the mapping carried in from Labs 3 and 4, so the Lab is only about the state. Eight Cases — comes up in Standby; start-lot on a ready carrier; the lot finishing on its own; an E-stop as `UnscheduledDowntime` with a reset that has to be pressed; a recipe downloading its setpoints; a recipe refused mid-lot; maintenance as `ScheduledDowntime`; and a lot refused on a carrier the host never asked for. Reference passes 8/8; the starting Program fails 7/8, passing only the recipe copy.

**The MES Panel** (`app/MESPanel.tsx`, `app/mes.ts`): the host. Writes host requests, reads what the tool reports, and explains in the host's words why a lot will not start. `readMes` derives everything from a Tag snapshot, and `npm run check:layers` refuses a runtime import of `src/station` from the panel, so the host cannot reach the Cell. `Lab.mes` declares which Lab shows it.

**`Lab.mes`** is a new optional field on `Lab`; `grade.ts` now also reports a runtime fault that happens inside a `neverWhile` window instead of calling it a clean window.

**Docs**: `docs/e10-states.md` (why the states partition time, the one-writer rule, enumerated Tags and their namespace, a command is an edge, recipes are downloads, the permissive, what is not modelled); `GLOSSARY.md` gains Host, Host Request, Start Permissive, Enumerated Tag, Availability, Unscheduled Downtime, Scheduled Downtime. 287 tests.
