# E10 states, and the host that reads them

Lab 5 is the first Lab that is not about a mechanism. It is about the number a fab manages a tool by, and about the interface that carries it.

## Why a state machine, and not a pile of flags

Everything before this Lab answers "may the door open?" or "is the carrier mapped?". A fab asks a different question, continuously, of every tool on the floor: **is it making wafers, and if not, why not?** That answer has to add up. The six SEMI E10 states are chosen so that they partition time — at every instant exactly one of them is true — which is what makes them summable into availability:

```
availability = Productive Time / Total Time
```

A tool that reports two states at once, or no state at all, cannot be summed. A tool that reports the wrong state sums to the wrong number, and the number is what capacity planning, maintenance scheduling and the OEE dashboard are built on. So the rule that this Lab teaches is not a style preference:

> `E10State` is written in exactly one place.

The reference does that with one `CASE`, one branch per state, one assignment per branch, and the fault handler *above* the `CASE` rather than beside it. The mistake the Tests are built to catch is the natural alternative: a fault handler that sets a state of its own. Two writers means the last one in Scan order wins, so a tool with a latched E-stop reads as `Standby` — healthy, idle, available — for as long as nobody looks.

## The six states

Numbers are ours; SEMI E10 names the states and does not number them. The order below is the declaration order in the Tag, so `NonScheduled` is 0 and `Productive` is 5.

| Value | State | Means |
| --- | --- | --- |
| 0 | `NonScheduled` | Not scheduled to run: no shift, no plan, no lot. |
| 1 | `UnscheduledDowntime` | Down, and it was not planned — a fault, a crash, an E-stop. |
| 2 | `ScheduledDowntime` | Down on purpose: maintenance, setup, a change. |
| 3 | `Engineering` | Running for engineering, not for product. |
| 4 | `Standby` | Ready and willing, with nothing to do. |
| 5 | `Productive` | Making wafers. The only state the fab is paid for. |

Two of these are routinely mixed up, and the mix-up is not cosmetic:

- **Maintenance is `ScheduledDowntime`, not `Standby`.** Folding planned work into Standby inflates availability — the tool looks ready while it is being serviced — and the same error in reverse hides real downtime.
- **`Engineering` is its own state.** Time spent qualifying a process is neither product nor downtime, and a fab that books it as one of the two is wrong about both.

## Enumerated Tags

`E10State` is an `INT` with names, declared as data:

```ts
{
  name: 'E10State',
  type: 'INT',
  direction: 'output',
  enum: ['NonScheduled', 'UnscheduledDowntime', 'ScheduledDowntime', 'Engineering', 'Standby', 'Productive'],
}
```

The checker resolves a member name to its number, so a Program says what it means:

```iecst
E10State := UnscheduledDowntime;
IF HostMode = MaintenanceMode THEN
  E10State := ScheduledDowntime;
END_IF;
```

Members work anywhere a value does: on the right of `:=`, in a comparison, and as a `CASE` label — `CASE E10State OF Standby:` is the shape this Lab is written in. Names are matched case-insensitively, like Tag names, because IEC identifiers are.

Three consequences, all of them enforced at load time rather than at 3 a.m.:

- **A misspelt member is a load error whose hint names the member you meant.** `E10State := Standb;` reports *"The nearest enumerated value is 'Standby', a member of 'E10State'"*. In a Lab whose whole subject is state names, a silent typo that leaves the state at its old value would be the worst possible failure.
- **Members share one namespace.** Two enums may not both declare `Engineering`, and no Tag may be called by a member name. IEC would keep them apart as `E_HostMode.Engineering`; this engine has no user-defined types yet, so the host mode enum carries a `Mode` suffix (`ProductionMode`, `EngineeringMode`, `MaintenanceMode`) and the clash is refused if you forget.
- **An unrecognised value is a fault, not a guess.** The reference's `ELSE` branch puts the tool in `UnscheduledDowntime`, because a state the Program does not know is not a state it can claim is healthy.

## The host interface

The MES Panel is the host. It is deliberately a different component with a different visual language, and `npm run check:layers` refuses a runtime import of `src/station` from it (ADR-0006). It can do exactly two things:

- **write host requests** — `HostScheduled`, `HostCarrierIn`, `HostStartLot`, `HostStopLot`, `HostRecipe`, `HostMode`, and a momentary `ResetBtn`;
- **read what the tool reports** — `E10State`, `RecipeLoaded`, `ProcessTime`, `WaferTarget`, `LotActive`, `LotsDone`, `StartPermissive`.

That is the real interface of a 300 mm tool in miniature. The host is another computer, owned by another group, and the only thing the two machines share is a Tag table. A Panel with a reference to the Station could set the state itself, and then the state would be a UI opinion rather than an equipment report.

## A command is an edge, not a level

`HostStartLot` is a bit the host turns on and leaves on. A Program that starts a lot *whenever that bit is true* starts another lot the instant the first finishes, and the tool runs lot after lot that nobody scheduled. So the reference latches the rising edge with `R_TRIG`:

```iecst
StartTrigger(CLK := HostStartLot);
...
ELSIF StartTrigger.Q AND StartPermissive THEN
  E10State := Productive;
  LotActive := TRUE;
END_IF;
```

The state and the lot change in the same Scan on purpose: a Scan of `Productive` with no lot active is a Scan of availability that never existed.

## Recipes are data

A recipe is a named preset of setpoints. Selecting one is a **download**: the Program copies the setpoints into the Tags the machine uses, and reports which recipe is loaded.

```iecst
IF HostRecipe >= 1 AND HostRecipe <= 3 AND E10State <> Productive THEN
  RecipeLoaded := HostRecipe;
END_IF;

CASE RecipeLoaded OF
  1: ProcessTime := T#2s; WaferTarget := 25;
  2: ProcessTime := T#4s; WaferTarget := 13;
  3: ProcessTime := T#6s; WaferTarget := 25;
END_CASE;
```

The `E10State <> Productive` guard is the whole lesson: **a download is not a live edit.** Changing the process time halfway through a lot does not shorten the lot, it changes the lot — the wafers that come out are neither the old recipe nor the new one. Real equipment refuses the download; the Test Case asks for a new recipe mid-lot and checks that both `ProcessTime` and `RecipeLoaded` stay put.

The times here are seconds, not the minutes a real process would take, so three recipes fit in a coffee break. Everything else about the shape is realistic.

## The permissive

`StartPermissive` is a Tag, not a local, so the host and the learner can both see *why* the tool will not start:

```iecst
StartPermissive := HostCarrierIn
  AND CarrierReady
  AND WaferCount >= WaferTarget
  AND NOT Faulted;
```

Four conditions, four different failures, and the Panel lists the ones that are currently blocking in the host's own words. The `WaferCount >= WaferTarget` clause is the one worth arguing about: it is the recipe/carrier mismatch check, and it is what stops a program processing four wafers against a recipe that expects twenty-five.

## What this Lab does not model

- **The chamber.** `ProcessTime` is a stopwatch, not a process: no temperature, no pressure, no plasma. Ticket 12 puts a chamber behind it.
- **SECS/GEM.** A real host speaks SECS-II messages over HSMS; the Panel writes Tag values (ADR-0006). The state machine is the same either way, which is the point.
- **Time accounting.** This Lab sets the state; it does not total the time spent in each one. That is the SCADA timeline in ticket 13.
- **Equipment constants and limits.** Real recipes are validated against the machine's capability before download. Here the range check is `1..3`.
