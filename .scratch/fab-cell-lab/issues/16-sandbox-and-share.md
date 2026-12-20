# 16: Sandbox and share link

**What to build:** After the Labs, the learner opens a Sandbox with the whole Cell and no grading, and can share their Program as a link that reopens it.

**Blocked by:** 09 (Lab 4), 12 (Lab 7), 13 (SCADA tab)

**Status:** done

- [x] Sandbox loads the full Cell with all Mechanisms, SCADA and MES Panel
- [x] Program is encoded in the URL hash; opening the link restores it
- [x] Sandbox does not affect Lab progress

## What shipped

- **Sandbox** (`src/station/lab/sandbox.ts`): a `Lab` whose `cases` is empty —
  the whole `efemCell`, every Tag, `mes: true`, starting from Lab 8's reference.
  `PROGRAMS = [...LABS, SANDBOX]` and `findLab` searches it; `LABS` is still the
  curriculum so the CI rule grades only Labs. `labLabel(lab)` names it "Sandbox"
  and Labs "Lab N · title".
- **LabPanel**: `graded = lab.cases.length > 0`; with no Cases it hides the
  Autograder and the reference run, offers "Load the worked Program", and says
  nothing is graded.
- **Fault-injection panel** (`src/app/FaultPanel.tsx`, `src/app/faults.ts`): the
  operator's plant-fault table in every Lab and the Sandbox — six faults, each a
  `PlantFault` (no new kinds), one lit per Tag with Inject→Repair, a summary
  count, and the fault's Tag and kind shown. Protocol gained `inject`/`repair`
  messages and `injections` on every state frame; the session catches a refused
  fault so a bad message cannot kill the worker.
- **Share link** (`src/app/share.ts`, `src/app/ShareLink.tsx`): UTF-8 →
  base64url in `#p=…`; `decodeProgram` refuses non-alphabet, non-UTF-8 and
  over-64k input and returns null; `shareUrl` replaces any older hash. Opening a
  link opens the Sandbox with that Program loaded (it wins over saved sandbox
  progress), shows "opened from a shared link", clears the hash with
  `replaceState`, and leaves Lab progress alone. Copy uses the clipboard with a
  readonly-field fallback.
- **Tests**: `src/app/share.test.ts` (6), `src/app/faults.test.ts` (8 — each
  fault proved to change the machine), `session.test.ts` +2 (inject/repair, refusal),
  `progress.test.ts` +3 (Sandbox's own key, no ladder), `grade.test.ts` +2
  (Sandbox shape, starting Program compiles).
- **Docs**: `docs/sandbox-and-share.md`; GLOSSARY +3 (Sandbox, Plant fault, Share link —
  the share-link term too → +3); README paragraph; `docs/bring-up.md`'s "no
  fault-injection panel yet" bullet replaced with what ticket 16 added.
- **Browser check** on built `dist` in Lightpanda: 28 checks, all passing —
  picker has 8 Labs + Sandbox; no Autograder button, worked Program loads and
  Sim Time advances; fault table inject/lit/Repair; Copy link → `#p=…` only;
  opening the link over a decoy reloads the linked Program, says it came from a
  link, clears the hash, loads clean, and survives a reload; Lab 1 returns to its
  own Program with both storage keys present.
