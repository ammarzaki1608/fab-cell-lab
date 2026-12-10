# Standard function block conformance

Every block the engine ships, what the standard says it does, and the test that
pins it down. Tests live in `src/station/functionBlocks.test.ts` and run at the
Station seam: Program text in, Sim Time advanced, instance members out.

**Honest status.** These behaviours are derived from IEC 61131-3 Part 2 and from
how MATIEC (the compiler behind OpenPLC, Beremiz and PLCverif) generates block
code. They have **not** yet been executed side by side with an OpenPLC runtime —
that run needs a real PLC runtime binary, and this sandbox has none. The item
stays open and is described at the end of this page. Where our behaviour
knowingly differs, the row says so.

## Parameter names

We use the IEC names, because a learner who moves to real hardware should
recognise them: `IN`, `PT`, `Q`, `ET` for timers; `CLK`, `Q` for triggers;
`CU`, `R`, `PV`, `CV`, `Q` for `CTU`; `CD`, `LD`, `PV`, `CV`, `Q` for `CTD`;
`S1`/`R`/`Q1` for `SR` and `S`/`R1`/`Q1` for `RS`.

## Timers

| Block | Behaviour we implement | Test |
|---|---|---|
| `TON` | While `IN` is TRUE, `ET` grows by one Scan period per Scan, capped at `PT`. `Q` becomes TRUE on the first Scan where `ET >= PT` and stays TRUE. When `IN` falls, `Q` clears and `ET` returns to 0. | `TON > starts timing…`, `…goes Q on the first Scan at or after PT`, `…drops Q and clears ET when IN falls` |
| `TOF` | `IN` TRUE holds `Q` TRUE and `ET` 0. When `IN` falls, `Q` stays TRUE while `ET < PT`. At `ET >= PT`, `Q` clears and `ET` holds at `PT`. | `TOF holds Q true for PT after IN falls` |
| `TP` | A rising edge on `IN` starts a pulse: `Q` TRUE for exactly `PT`, whatever `IN` does during it. A rising edge during the pulse is ignored. | `TP pulses for exactly PT whatever IN does in between` |

Timers count **Sim Time**, not wall time. Driving the speed slider to 0.25×
slows the picture and leaves the timer's relationship to `ET` untouched; the
`follows Sim Time` test asserts exactly that.

## Edge triggers

| Block | Behaviour | Test |
|---|---|---|
| `R_TRIG` | `Q` is TRUE for the one Scan after `CLK` goes FALSE → TRUE. | `fires R_TRIG for exactly one Scan on a rising edge` |
| `F_TRIG` | `Q` is TRUE for the one Scan after `CLK` goes TRUE → FALSE. | `fires F_TRIG for exactly one Scan on a falling edge` |

"Exactly one Scan" is the whole point: a rising edge in a machine that cycles
every 10 ms must restart a sequence once, not for as long as the operator holds
the button.

## Counters

| Block | Behaviour | Test |
|---|---|---|
| `CTU` | Counts rising edges on `CU` into `CV`. `Q` is TRUE while `CV >= PV`. `R` clears `CV` to 0 and `Q` to FALSE, and wins over a simultaneous edge. | `CTU counts rising edges and stops at PV` |
| `CTD` | `LD` loads `CV` from `PV`. Rising edges on `CD` decrement `CV`. `Q` is TRUE while `CV <= 0`. | `CTD loads PV and counts down` |

## Latches

| Block | Behaviour | Test |
|---|---|---|
| `SR` | Set-dominant: `Q1 := S1 OR (NOT R AND Q1)`. Both inputs TRUE → TRUE. | `SR is set-dominant`, `SR holds its value when neither input is true` |
| `RS` | Reset-dominant: `Q1 := NOT R1 AND (S OR Q1)`. Both inputs TRUE → FALSE. | `RS is reset-dominant` |

Set-dominant versus reset-dominant is not a detail. On a tool with a door
interlock, `SR` keeps the door locked when a lock and an unlock request arrive
in the same Scan; `RS` does the opposite. Getting this the wrong way round is a
safety bug, which is why both are here with a test each.

## Instance semantics

An instance is declared in the Program, not the Tag Table:

```st
VAR
  DoorTimer : TON;
  Cycle : R_TRIG;
END_VAR
DoorTimer(IN := OpenBtn, PT := T#800ms);
Cycle(CLK := DoorTimer.Q);
DoorOpenCmd := Cycle.Q;
```

Rules the tests enforce:

1. **State is per instance.** Two `TON`s started at different Scans hold
   different `ET` (`keeps two instances of the same type apart`).
2. **A block runs only when it is called.** An instance inside an `IF` that is
   FALSE keeps its state and does not advance (`only advances an instance that
   the Program calls this Scan`). This is IEC behaviour and a common bug in
   hand-rolled PLC code.
3. **State is re-created by load and by Reset**, never shared across programs
   (`clears instance state on reset and on a fresh load`).
4. **`VAR` names are checked**: duplicate instance, instance clashing with a Tag,
   unknown member, unknown parameter and wrong parameter type all become
   Diagnostics before the Program runs (`Function blocks: diagnostics`).

## Known deviations

| Area | IEC | This engine | Why |
|---|---|---|---|
| Instance declaration | Inside `VAR … END_VAR` with a `VAR_INPUT`/`VAR_OUTPUT` split per block type | One flat `VAR` block listing instances | No user-defined blocks yet; flat is enough to teach instance identity |
| Uncalled instance | Not executed | Not executed | Same |
| `TON` first Scan | `ET` starts at 0 on the Scan `IN` rises | The Scan that sees `IN` TRUE already counts its period | The Station's Scan *is* the elapsed step; a 10 ms Scan that observed a rising edge has already taken 10 ms |
| Time base | Task interval | `scanPeriodMs` | One task, one interval |

The `TON` row is the one that would show up in a side-by-side diff with OpenPLC
by up to one Scan period. It is recorded here rather than hidden.

## Open item: the runtime cross-check

Not done, and this page should not imply otherwise. To close it you need a real
IEC 61131-3 runtime on the same input — MATIEC compiling a Program, or OpenPLC's
runtime executing it — and a diff of the Tag trace against this engine's.

What to compare, in the order the differences would show up:

1. **`TON` at a Scan boundary.** Drive `IN` TRUE and watch the Scan on which `Q`
   rises. This engine already counts the period of the Scan that saw the edge, so
   it is up to 10 ms early against a runtime that starts `ET` at 0.
2. **`TOF` and `TP` the same way.** Same one-Scan question, opposite direction.
3. **`CTU` on a `PV` change.** Whether the counter re-evaluates when `PV` drops
   below `CV` without a new count.
4. **`R_TRIG` across an un-called instance.** One Scan called, one not, one
   called: does `M` hold the pre-gap input?

Everything else on this page is a transcription of the standard with a test on it;
these four are the behaviours where a real compiler and a clean-room
reimplementation legitimately differ.
