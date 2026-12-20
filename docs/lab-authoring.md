# Authoring a Lab

A Lab is data. There is no per-Lab code path: the Autograder, the UI and the CI
rule all read the same `Lab` object, so a new Lab is a new object and a new test
case list — nothing else.

## The shape

```ts
export const lab2: Lab = {
  id: 'lab-2-e84-handoff',
  number: 2,
  title: 'E84 handoff',
  briefing: ['paragraph one', 'paragraph two'],
  allowedTags: cell.tags.map((tag) => tag.name),
  cell,
  starting: '// what the learner opens',
  reference: '// what must pass',
  cases: [
    {
      id: 'out-of-service-blocks-load',
      title: 'A LOAD request is refused while out of service',
      teaches: 'Why E84 has an out-of-service signal at all.',
      steps: [
        { kind: 'set', tag: 'OosLine', value: true, note: 'host takes the port out of service' },
        { kind: 'set', tag: 'LoadReq', value: true },
        { kind: 'check', label: 'LOADACK must stay low', expect: { kind: 'stays', tag: 'LoadAck', value: false, forMs: 500 } },
      ],
    },
  ],
}
```

Register it in `src/station/lab/index.ts` — `LABS` is in teaching order.

## Steps

| Step | Meaning |
|---|---|
| `set` | Force an input Tag to a field value, then run one Scan so the Program sees it. Forced, not merely written: a Mechanism writes its own sensors every substep and would otherwise overwrite the step within a millisecond — a Case that says "the port door is open" has to *stay* open. |
| `advance` | Advance Sim Time by a wall-clock amount, one Scan at a time. |
| `when` | Advance until a Tag holds a value, or fail the Case with the Tag and the budget it was given. What a Case about motion needs: "wait until a wafer is gripped", not "advance 400 ms and hope". |
| `inject` | Put a fault of the plant into the Cell at this point: a sensor that lies, a valve that is slow, a chamber that leaks. Nothing is forced and nothing is faulted in the Program — the machine simply stops being well, and the Program finds out through Tags like it always does. See `docs/bring-up.md`. |
| `repair` | Take an injected fault out again, by the Tag it was injected on. Repair is not acknowledge: it fixes the machine and leaves whatever alarm the Program raised exactly as it was. |
| `check` + `equals` | Assert a value right now. |
| `check` + `becomes` | Assert a Tag reaches a value within a window; fails with the Scan it gave up on. |
| `check` + `stays` | Assert a Tag holds a value for a whole window; fails on the Scan it changed. |
| `check` + `neverWhile` | A guard: while `whileTag` holds `whileValue`, `tag` must never hold `value`, over the whole window. The only Expectation that can fail a Program which does the right things in the wrong order — use it for every interlock (see `docs/sequence-logic.md`). |
| `check` + `approaches` | An analog claim: `tag` comes within `tolerance` of `value` within `withinMs`, and — with `forMs` — stays inside that band for the whole window. The failure says whether it never arrived or arrived and then left. |
| `check` + `max` | A ceiling: `tag` never exceeds `limit` over `forMs`. Use it for a process window's upper bound, so a Program that lands on the setpoint by overshooting it is still wrong. |

`when` is a step, not a Check: it settles *when* the Case acts, so a slow
mechanism (a 1.1 s robot move) does not turn every Case that follows into a race
against a wall-clock guess. It has a deadline, so a Program that never arrives is
a failure rather than a slow Case.

The analog pair needs one habit: `approaches` without `forMs` only means the value
passed through the band, and a pumpdown passes through everything on its way down.
Put a `when` before it — "wait until the Program admits gas" — or give it a
`forMs`, or the Case will grade a transient as a settle.

A Case may also declare its own carrier with `foup: { slots: [2, 9] }`, which is
what makes a Lab's arithmetic checkable — two wafers in, two counted — without
depending on the Lab's default one.

`stays` is the one that catches real bugs. A check-at-the-end grader passes a
Program that pulses an output on for one Scan; `stays` does not. `neverWhile` is
its conditional cousin: `stays` says "never", `neverWhile` says "never while the
machine is in this state", which is what an interlock actually promises.

## The three rules a Lab must satisfy

They are enforced by `src/station/lab/grade.test.ts`, so CI refuses a Lab that
breaks them:

1. **The reference passes.** All Cases, no Diagnostics.
2. **The starting Program fails**, and fails with a reported Tag and Scan — a
   starting Program that fails on a Diagnostic teaches nothing about logic.
3. **Every Case teaches something** (a `teaches` line) and every Tag named in a
   step exists in the Cell.

## Writing the Cases before the reference

Write the reference last. A Case is a statement about machine behaviour — *"the
door must shut within 2 s of the permissive dropping"* — and if you write the
reference first you will unconsciously encode whatever it happens to do. The
order that works:

1. Prose: what must be true, in the operator's words.
2. Cases: the smallest set of steps that would catch a Program that violates it.
3. Signals a Program must see: a Mechanism steps every millisecond but a Program samples the Tag table once per 10 ms Scan. Anything a Case asserts on has to be held for at least one Scan, or no Program could ever observe it — hence the pulse stretch on `COMPT` in the E84 mechanism. Check `src/station/mechanisms/` before asserting on a signal that appears for an instant.
3. Reference: the shortest Program that passes.
4. The starting Program: the one the learner is most likely to write first,
   which must fail.

Then run the Case against a deliberately broken reference (drop the interlock,
latch the request, read the sensor the command moves) and confirm the Case
catches it. A Case that cannot fail is documentation, not a test.

## Giving a Lab a ladder version

Only a Lab whose logic is a boolean equation has one — an interlock, not a
sequence. Add `ladder: { starting, reference }` to the Lab (see
`src/station/lab/lab1.ts`) and nothing else: the editor's Ladder tab enables
itself, and `src/station/ladder/ladder.test.ts` loops over every Lab with a
ladder and requires the reference rungs to lower and pass every Case while the
starting rungs fail some. Both rungs are graded as the Structured Text they
lower to, so there is no ladder version of the Cases to keep in step.
`docs/ladder.md` has the lowering rules and what the editor will refuse.

## Cost

Every Case runs on its own Station from Scan 0, so a Lab costs the sum of its
Cases' Scans. At a 10 ms Scan, a 2 s window is 200 Scans — cheap. Keep the
longest Case under a few thousand Scans and the Autograder stays instant.
