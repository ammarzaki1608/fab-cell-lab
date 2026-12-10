# Sequence logic: what a step machine is for

Lab 3 asks you to clamp a carrier, dock it and open its door — in that order,
with each step confirmed and each step timed out. This page is the reasoning
behind that shape, because the shape is what transfers to real equipment. The
particular actuators are not.

## Why not just write the conditions?

You could try to write the load port as a pile of combinational rules:

```
ClampCmd  := CarrierPresent AND LoadStart;
DockCmd   := CarrierPresent AND LoadStart AND ClampClosedSensor;
DoorOpenCmd := CarrierPresent AND LoadStart AND DockInSensor;
```

That is not wrong, exactly — it is a state machine written by hand, with the
states implied by which sensors happen to be TRUE. It breaks in three ways the
moment the machine gets real:

1. **There is nowhere to remember anything.** "I have asked for a carrier and it
   has not arrived yet" is not a sensor. Sequences need memory, and implying it
   from sensor combinations works until two states share one combination.
2. **A failure has nowhere to live.** When the dock jams, all these rules stay
   TRUE and keep commanding into the jam. There is no state that means *stopped*.
3. **Time has no home.** "It should have confirmed by now" needs a timer, and a
   timer needs a step to be timing.

So the Program carries an explicit state — a step number — and every Scan asks
one question: *which step am I in, and is it finished?*

## The four rules of a step

Every step in a well-written sequence has exactly four things:

```iecst
  30: (* Open the port and FOUP doors together *)
    ClampCmd := TRUE;          (* 1. the outputs this step holds        *)
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF DoorOpenSensor THEN     (* 2. the sensor that confirms it        *)
      SequenceStep := 30 + 10; (* 3. the only way out, on confirmation  *)
    END_IF;
                               (* 4. the watchdog below times it out    *)
```

- **Outputs it holds**, re-asserted every Scan. Not set once — a PLC Scan is the
  whole Program, every 10 ms, from the top. Setting an output once and expecting
  it to stay set is a bug that hides until someone else writes the Tag.
- **A confirmation sensor.** Not the command. You did not clamp the carrier
  because you asked; you clamped it when the sensor agrees.
- **One exit**, and it goes forward only on that confirmation.
- **A watchdog.** If the confirmation does not arrive, another step is taken —
  the fault step.

## Why the numbers are 10, 20, 30

Nothing in the language needs them. They are a maintenance habit: inserting a
step between 10 and 20 gives you 15, and no other step number changes. A
sequence numbered 1, 2, 3 has to be renumbered, and renumbering is how a
commissioning engineer introduces a bug at 2 a.m.

## The trap this Lab was written from

Here is the bug I wrote into the reference solution, and the trace that caught it:

```
1600 ms  step 40  clamp TRUE  dock TRUE  door TRUE   ← loaded, door open
2100 ms  step 40  clamp TRUE  dock TRUE  door FALSE  ← the door closed itself
```

The Program defaults every command to FALSE at the top of each Scan, then the
CASE sets the ones the current step needs. Step 40 — "loaded" — forgot
`DoorOpenCmd`. So for one Scan the door command fell to FALSE and the port closed
on a carrier it had just opened, putting the wafers out of reach of the robot
that was about to fetch them.

Two lessons, and they cost a lab ticket to learn:

- **Defaults are right, but each step must then assert everything it holds.**
  The alternative — no defaults, commands latched across steps — is worse: a step
  can leave a command on that the next step never expected.
- **Look at a trace, not at the code.** The code reads correctly. Three numbers
  printed once per 100 ms show the door closing on its own.

The Case `load-in-order` now fails a Program that closes the door at step 40, and
a unit test drives the reference and asserts the doors stay open for 3 s while
loaded.

## The watchdog, and why one timer per step

The plainest watchdog in IEC 61131-3 is `TON` per step:

```iecst
ClampTimer(IN := SequenceStep = 10, PT := T#3s);
DockTimer(IN  := SequenceStep = 20, PT := T#3s);
...
IF ClampTimer.Q OR DockTimer.Q THEN SequenceStep := 90; END_IF;
```

Only the live step's timer is enabled, so only it counts. A step change drops the
previous timer's `IN`, which resets it — the next time that step is entered it
starts from zero. One timer instance is more elegant and much harder to get
right: a shared timer has to be reset on every step change, and "reset" in
IEC 61131-3 means driving `IN` FALSE for at least one call of the block, which
is not something you can do in the middle of a Scan.

Three seconds is a choice, not a standard. It has to be longer than the slowest
healthy stroke (this dock is 1.2 s) and short enough that an operator is not left
watching a dead machine. Too tight and a cold morning with dry air faults the
port; too loose and a jammed carrier sits there for a minute.

## The fault step is a state, not a message

Step 90 exists and does nothing:

```iecst
  90: (* Faulted. Nothing is commanded and nothing moves. *)
    SequenceStep := 90;
```

Because the commands default to FALSE above the CASE, arriving here drops the
clamp, the dock and the door in one Scan and keeps them dropped. That is what
"safe state" means for this machine: pneumatic clamps fail open, the door closes,
and the carrier sits on the shelf where the OHT can take it back.

A fault that merely lights a lamp and keeps sequencing is not a fault, it is a
warning. The difference is whether the machine can still do damage.

## Emergency stop is not pause

```iecst
IF ES THEN
  SequenceStep := 0;
END_IF;
```

Clearing the step — rather than keeping it — is deliberate. A machine that
resumes at step 30 after an operator has reached inside it will act on a world
that has changed. Resuming from Idle costs a few seconds; resuming mid-step costs
fingers. Note also the start transitions test `NOT ES`: with the stop held, a
sequence must not restart itself the instant its step clears.

## The reverse sequence is a second sequence

Unload is not load run backwards. It is four steps with its own interlocks, and
the one that matters is first: **the door closes before anything else moves**.
Undocking a carrier with the FOUP door open tears the door off against the port
plate. The Case `unload-reverses-the-sequence` asserts it as an invariant:

```ts
{ kind: 'neverWhile', tag: 'DockCmd', value: false,
  whileTag: 'DoorOpenSensor', whileValue: true, forMs: 2000 }
```

"Never *this*, while *that*" is how every interlock in this project is expressed,
and it is the only check that catches a Program doing the right things in the
wrong order. An instant check sees each step succeed on its own; an invariant
sees the order.

## Where the sensors tell you the truth

Each actuator here has a **position Tag** (REAL, continuously) and **two seat
sensors** (BOOL, at the ends). The seat sensor trips a little before the
mechanical stop — 98 % of travel — exactly as a proximity switch does on real
hardware. So:

- A Program that waits for `ClampClosedSensor` advances at 98 %, while the pin is
  still creeping the last 6 mm. That is correct, and it is why the position Tag
  exists: an HMI shows 0.995 while the sensor already says closed.
- A Program that waits for `ClampPosition = 1` waits for the mechanical stop,
  which is slower and, on a real machine, may never be reached exactly because
  the Tag is a float with pressure on it.

## What this Lab is not

- **Not a real load port sequence.** Real ones also unlock the FOUP door latch
  keyed to carrier identity, map the wafers slot by slot before declaring the
  carrier available, and manage nitrogen purge and door-seal vacuum.
- **No mechanical interlocks.** Real ports have hard-wired interlocks that stop
  the plate moving with the door open, whatever the PLC says. Here the Program is
  the only guard, so the invariants in the Test Cases carry that job.
- **No motion safety.** No safe-torque-off, no light curtain, no two-hand
  controls, no door-lock solenoid. `ES` is a boolean and the actuators obey it.
- **No partial-stroke faults.** An actuator either reaches its seat or the
  watchdog fires; there is no "stuck at 60 %, drawing current" model.

The transferable part is the shape: an explicit step, a confirming sensor, one
way forward, a watchdog on every step, a fault step that commands nothing, and a
stop that clears rather than pauses.
