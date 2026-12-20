# Ladder

Ladder is the second way to write a Program in this lab, and the point of it is
that it is not a second Program. A rung is a picture of a boolean equation, so
the editor lowers the diagram to Structured Text and the text goes through the
one checker, the one scan engine and the one Autograder. Nothing downstream
knows a rung was drawn.

```
OpenBtn ──┤ ├── RobotHome ──┤ ├── TransferActive ──┤/├────( DoorOpenCmd )
```

lowers to

```st
(* Rung 1 · the request is OPEN, the robot at home, and no transfer running *)
DoorOpenCmd := OpenBtn AND RobotHome AND NOT TransferActive;
```

That lowering is literally the source the Autograder runs. There is no ladder
interpreter, no per-rung evaluation and no second set of semantics to keep in
step (see [ADR-0002](adr/0002-st-canonical-ladder-lowers.md)).

## What each element lowers to

| Element | Drawn | Lowers to |
| --- | --- | --- |
| Normally open contact | `┤ ├` | the Tag itself |
| Normally closed contact | `┤/├` | `NOT <tag>` |
| Contacts in series | left to right | `A AND B AND C` |
| Parallel branch | paths stacked | `(A AND B OR C)` |
| Coil | `( )` | `Out := <power>;` |
| Set coil | `(S)` | `IF <power> THEN Out := TRUE; END_IF;` |
| Reset coil | `(R)` | `IF <power> THEN Out := FALSE; END_IF;` |
| Block box | `TON T1` | `T1(IN := <power>, PT := T#3s);` then power continues from `T1.Q` |

A few consequences worth knowing, because they are the rung being honest rather
than the editor being clever:

- **A rung with no contact is wired to the rail**, so `DoorOpenCmd := TRUE;`.
- **A coil ends the rung.** Put anything after it and lowering refuses with a
  reason: a coil is the output, and "power flows past a coil" is not a thing.
- **A rung with no coil and no block measures and does nothing** — also refused.
- **A set coil remembers and a plain coil does not.** In the editor, "add a
  contact" inserts it in front of the closing coil rather than after it, because
  that is where the contact belongs in the rung.
- **One name is one block.** Two boxes of different types that share an instance
  name are refused; two boxes of the same type are one block called twice, which
  is how a real timer is reused.

## Block boxes

A box wires the rung's power flow to the block's input parameter and continues
from its output member:

| Block | Rung feeds | Rung continues from |
| --- | --- | --- |
| `TON`, `TOF`, `TP` | `IN` | `Q` |
| `R_TRIG`, `F_TRIG` | `CLK` | `Q` |
| `CTU` | `CU` | `Q` |
| `CTD` | `CD` | `Q` |
| `RS` | `S` | `Q1` |
| `SR` | `S1` | `Q1` |
| `PID` | — | refused: an analog loop is a number, not a current |

The other parameters are the box's own fields in the editor (`PT := T#1s` is
what a new timer starts with, because a timer with no preset is a box that
quietly does nothing). The instances are declared in the `VAR` block the
lowerer emits, so the members are real members: `DoorTimer.Q` can be read by a
contact in another rung.

## Power flow

While a Program is loaded, every element of every rung shows whether power is
reaching it, read from the Scan on screen — including a past Scan, when the
history scrubber is dragged. The reading is computed by `energise(doc, snapshot)`
from Tag values and block members and nothing else; it is a light on the
diagram, not a simulation, and it cannot feed back into the Program.

A contact lights when power arrives *and* it conducts, so the first dark contact
in a series chain is the condition that stopped the rung — which is the question
an operator looking at a ladder is actually asking. A coil lights when power
reaches it. A branch lights each path separately and shows the `OR` of them at
the branch.

## What ladder cannot say, and why it is not a gap

Only **Lab 1** has a ladder version, and that is the honest answer to "why not
every Lab". A rung is a boolean equation: it is exactly the right shape for an
interlock with permissives, and it has nothing to say about *sequence*. The rest
of the course is a step machine — a `CASE` over a step number, watchdogs per
step, a resume that reads the switches — and there is no rung that means "step
40 waits for the dock to reach 1". Pushing a sequence into ladder means latch
bits and one-shot coils, which is a known way to write a sequence and a known
way to make it unreadable; the lab teaches the `CASE` instead and says so.

The editor draws and lowers nested branches if they are in the document, but
only adds contacts to a path: a branch inside a branch is legal ladder and
nobody has needed one here yet.

## Where a Lab's ladder lives

A Lab that has one carries both starting rungs and reference rungs:

```ts
ladder: { starting: LADDER_STARTING, reference: LADDER_REFERENCE }
```

Both are data (`src/station/ladder/types.ts`), so the ladder is graded the same
way a typed Program is: `lowerLadder(lab.ladder.reference)` must lower, and the
text it produces must pass the Lab's Cases while the starting rungs fail some.
`src/station/ladder/ladder.test.ts` enforces that for every Lab that has a
ladder, and the browser check for this ticket confirmed Lab 1's reference rung
graded "All 7 Test Cases pass." in the page.

The learner's rungs are saved with their progress (`ladder` and `mode` in the
per-Lab progress blob) and a malformed stored document falls back to the Lab's
starting rungs rather than the page crashing.

## Files

- `src/station/ladder/types.ts` — the diagram as data.
- `src/station/ladder/lower.ts` — lowering and the rung-to-line spans that let
  a checker diagnostic be reported as "Rung 2" rather than "line 7".
- `src/station/ladder/flow.ts` — which blocks can sit in a rung and how.
- `src/station/ladder/energise.ts` — power flow from one Snapshot.
- `src/station/ladder/edit.ts` — the editor's pure document edits, including
  where adding an element actually puts it.
- `src/app/LadderEditor.tsx` — the rungs, the chips and the lowered-text view.
- `src/station/ladder/ladder.test.ts` — lowering, refusal messages, semantics on
  a real Station, power flow, edits, and Lab 1's ladder in the Autograder.
