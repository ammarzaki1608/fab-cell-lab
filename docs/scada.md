# The SCADA tab

The SCADA tab is the supervisor's window onto the Cell. It is deliberately a
different thing from the Tag panel beside it:

| | Tag panel | SCADA tab |
|---|---|---|
| Shows | what every Tag holds **now** | what the Tags have been doing |
| Owns | nothing | a 60 s history, an alarm list, an event log, an E10 clock |
| Can do | force an input | acknowledge an alarm |

It cannot move the machine and it cannot change a Tag value. Everything on it is
derived from a `ScanSnapshot`, which is the only thing it is given —
`scripts/check-layers.mjs` fails the build if any of `src/app/scada.ts`,
`SCADAPanel.tsx` or `AlarmBanner.tsx` imports the Station at runtime. That is
not tidiness: a supervisor that reaches into a mechanism will one day disagree
with the PLC, and nobody will know which one the operator was looking at.

## The alarm catalogue is data

`src/app/scada.ts` exports `ALARMS`, an array of definitions:

```ts
{ id: 'pump-fault', tag: 'PumpFault', is: 'TRUE', priority: 'critical',
  message: 'Pump fault: the chamber is no longer being pumped.' }
```

- `is: 'TRUE'` tests a BOOL Tag; `'above'` / `'below'` compare a numeric Tag with
  `limit` (one entry watches `PressureMbar > 9`, which is what a forgotten
  scaling factor looks like from above).
- A Tag the current Cell does not declare is **absent**, and absent is not
  faulted: a Lab with no pump raises no pump alarm.
- A test asserts every definition names a Tag `efemCell` actually declares, so an
  alarm can never rot into a condition that is silently never true.

An alarm instance has three states, as the operator sees them:

| Condition | Meaning | Banner |
|---|---|---|
| `active-unacknowledged` | condition true, nobody has seen it | shown, blinking, `Acknowledge` offered |
| `active-acknowledged` | condition true, operator has seen it | shown, steady, `all acknowledged` |
| `cleared` | condition false again | off the banner; raise and clear both in the log |

Acknowledging is a **record, not a repair**: it sets a flag on the alarm
instance, writes no Tag, resets no fault. A fault stays latched and the alarm
stays active until the Program's latch is reset — an operator cannot
acknowledge a machine back to health, which is the whole reason alarm handling
is separate from control.

Sorting is `critical` → `high` → `medium`, then oldest first, so the banner's
top line is the loudest thing that is wrong.

## The trend ring buffer

The buffer holds **60 s of Sim Time** at one sample per **100 ms of Sim Time** —
600 samples, ten a second. Two things that are not the Scan period:

- The Scan is 10 ms. Sampling every Scan would be 6000 pointless points.
- Samples are stamped and aged in **Sim Time**, not wall-clock. At 8× speed the
  window still covers 60 s of simulated running, and at 0.25× the trace still
  covers the same 60 s, just more slowly.

Each sample keeps only **numbers** (bools, arrays and enumerations are dropped),
which is why a pen can be pointed at any visible numeric Tag but not at a bit or
a wafer map. The newest sample replaces rather than duplicates when Sim Time has
not moved.

Pens: two, chosen from a `<select>` of every numeric Tag. Each pen is scaled to
its own min/max inside the window, because `PressureRaw` runs 5500…27648 while
`ThrottlePosition` runs 0…100, and one shared axis would flatten one of them to
a line. The legend prints the current value and the range the pen is using.

If Sim Time goes **backwards** the history is dropped and started again: that
means the Station was reset or a new Program began at Scan 0, and a 60 s window
spanning two different runs is not history, it is a lie.

## The event log

Four kinds of event, each stamped in Sim Time:

| Kind | When |
|---|---|
| `ALARM` | an alarm condition became true |
| `ACK` | the operator acknowledged an active alarm |
| `CLEAR` | an alarm condition went false |
| `E10` | `E10State` changed: `E10 state Standby → Productive` |

The log keeps the last 200 entries and shows newest first. A level that stays
level is one event, not one per Scan: the transitions are edge-detected by
comparing this Snapshot's alarm set with the previous one.

## The E10 timeline

The timeline is not a recorded video of states — it is the sum of how long each
**state was held**, accumulated from Sim Time:

```
held(previous) += now − since      then since := now, current := newState
```

`e10Timeline()` adds the current state's time *so far*, so the bar grows while
the tool sits in a state, exactly as a real state-time report does. The slice
table lists all six states in enumeration order with time and percentage, most
of them at zero — an availability report that hides the zeros is one nobody can
audit.

The state names come from the Tag's own `enum` declaration, not from a list in
the panel, so the timeline follows the Tag Table rather than a copy of it.
Labs before 5 have no `E10State` at all and no timeline is drawn.

## What is not modelled

- **No horn, no shelving, no alarm flood control.** Real SCADA has horn
  silence, shelving and first-out grouping; here the banner is a line and the
  log is a list.
- **An unacknowledged clear is dropped.** ISA-18.2 keeps it on screen until
  acknowledged; this tab clears the alarm and leaves the event in the log.
- **No archive beyond the window.** The ring buffer is 60 s of Sim Time. There
  is no historian, no export, no persistence across a page reload.
- **Acknowledgement is per browser session.** It is not saved, and reloading the
  page starts with every alarm unacknowledged.
- **Sampling is taken from the Snapshots the Worker reports**, at up to 30 a
  second of wall-clock. Below about 3× speed that gives the full 100 ms Sim
  resolution; at 8× a sample lands every ~266 ms of Sim Time instead, and the
  trace is correspondingly coarser. The timestamps are always truthful.
