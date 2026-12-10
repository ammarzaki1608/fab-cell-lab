# 11: Lab 6: Slit Valve and wafer transfer

**What to build:** The Transfer Robot picks a wafer from the open FOUP, passes it through the Aligner, opens the Slit Valve and places the wafer in the Process Chamber, then returns it. The learner sequences it with interlocks (never move through a closed Slit Valve) and timeouts.

**Blocked by:** 04 (Standard function blocks with instance semantics), 06 (Realism pass), 08 (Lab 3)

**Status:** done

- [x] Transfer Robot (2-axis + vacuum gripper), Aligner and Slit Valve Mechanisms with Motion Profiles
- [x] Robot moves to named stations by command Tags; in-position and vacuum-ok are input Tags
- [x] Test Cases: full round trip, Slit Valve interlock respected, vacuum lost mid-move raises alarm and stops
- [x] Wafer is visibly carried along the path

## What shipped

**The mechanism** — `src/station/mechanisms/waferTransfer.ts`. One module, because
the arm, the vacuum pad, the aligner chuck and the chamber's wafer switch are one
machine: the arm is the only thing that can put a wafer on the chuck, and the chuck
cannot know a wafer is on it without the arm that put it there. Two servo axes
(`RobotTheta`, `RobotRadius`) driven by the same Motion Profile as every other
mechanism; a station is a bearing and a radius, so anything in reach is reachable.

- A **pick** completes only when the vacuum switch has read vacuum for `vacuumMs`
  — `VacuumOk` is written by the mechanism and read back by it, so forcing it FALSE
  is a real vacuum failure, not a trick.
- A **move into the chamber** through a shut `SlitValveOpenSensor` stalls the arm
  and raises `RobotBlocked` instead of crashing.
- `WaferLost` latches when the vacuum drops with a wafer on the blade.
- Stations and timing live in `src/station/cells/transfer.ts` and are shared with
  the renderer, so an arm can never reach for a chuck that is not drawn there.
- `AlignerAngle` publishes the chuck's angle so the spin is visible without the
  renderer guessing at an animation.

**Lab 6** — `src/station/lab/lab6.ts`, 5 Cases: full round trip, the slit-valve
interlock (`neverWhile RobotStationCmd = Chamber while SlitValveOpenSensor = FALSE`),
the aligner that cannot be skipped (`neverWhile RobotAtStation = Chamber while
AlignerDone = FALSE`), a vacuum lost mid-move, and an empty carrier that must
time out rather than wait forever. Reference 5/5; the starting Program fails 5/5.

**Grading teeth** (`lab6.test.ts`): a "no aligner" Program, a Program that commands
the chamber first, and a Program that confirms its grip with a 100 ms timer instead
of the switch — the last one fails `full-round-trip` because the blade is empty and
no wafer ever reaches the chamber.

**New Lab step kind `when`** (`{ tag, value, timeoutMs }`): advance until the Cell
agrees, or fail with the Tag and the budget. Cases about motion settle on the
machine's own timing instead of a wall-clock guess. Implemented in the Grader and
in the Replay (a `when` that never comes is `stuck`, not slow).

**Engine change — two Tags may declare the same enumeration.** Members still share
one namespace, but two enums may now share a member when it means the same number
in both (`RobotStationCmd` and `RobotAtStation` are the same four places). A name
that means two different numbers is still a load error naming both Tags, which is
what keeps `HostMode.Engineering` and `E10State.Engineering` apart.

**The scene** — `src/app/scene/transfer.ts` plus `transferGeometry.ts`: the chamber
built from strips around a real 60 mm slit, the arm solved from its polar axes with
a consistent elbow sense, the blade, the chuck with two marks that turn with
`AlignerAngle`, the gate sliding into the chamber body, and the wafers that have
left the carrier removed from the stack. The EFEM's left window is now a 0.68 × 0.5 m
view window, and the envelope check learned to rotate a plane by its Y rotation
rather than call a sideways window 0.68 m of X.

**Docs** — `docs/wafer-transfer.md`, `docs/lab-authoring.md` (the `when` step),
`GLOSSARY.md` (Transfer Robot, Robot Station, Servo Axis, Blade, Vacuum Gripper,
Vacuum Ok, Aligner, Notch, Pick and Place, Blocked Move), README.
