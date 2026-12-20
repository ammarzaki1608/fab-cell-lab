# 15: Ladder Front End lowering to the same Program

**What to build:** The learner can write in ladder (contacts, coils, set/reset, function block boxes) and it runs on the same engine as Structured Text, because ladder lowers to a checked Program.

**Blocked by:** 04 (Standard function blocks with instance semantics), 05 (Autograder and Lab 1)

**Status:** done

- [x] Ladder editor with NO/NC contacts, coils, set/reset coils, series/parallel branches and FB boxes
- [x] Ladder lowers to the same checked Program as ST; no second scan engine
- [x] Power flow is visualised live on rungs while running
- [x] The Lab 1 reference solution rewritten in ladder passes Lab 1's Test Cases

## What shipped

- **`src/station/ladder/`** — a headless ladder module: `types.ts` (the diagram as
  data: contacts, branches, coils, boxes), `flow.ts` (which blocks can sit in a
  rung, and where their `Q` is), `lower.ts` (the whole front end: a pure function
  from a diagram to the text of the Program it pictures, plus rung-to-line spans),
  `energise.ts` (power flow from one Snapshot), `edit.ts` (the editor's pure
  document edits), `index.ts`.
- **Lowering, not interpreting** — series contacts are `AND`, paths in parallel are
  `OR`, a coil is `Out := <power>`, set/reset are `IF <power> THEN … := TRUE/FALSE`,
  a box is `Inst(IN := <power>, PT := T#3s)` with power continuing from `Inst.Q`.
  Instances are declared in a `VAR` block the lowerer emits. There is no second
  scan engine: the text goes through `compileProgram` and the one Station.
- **Refusals with reasons**: an empty rung, a coil that is not last, a rung with
  no coil or block, an empty contact/coil Tag, a branch with no paths or an empty
  path, a box with no instance name or a name that is not one word, a `PID` box
  (no `Q` to carry power), one instance name declared as two block types.
- **Checker diagnostics point at a rung**: `rungOfLine` maps a Structured Text
  line back to the rung it came from, so the page says "Rung 2" and not "line 7".
- **Block boxes** for `TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD, RS, SR`; new boxes
  get `PT := T#1s` / `PV := 10` rather than a blank that would do nothing.
- **Power flow live on the rungs**, read from the Scan on screen (a past Scan
  too): each contact lights when power reaches it and it conducts, a coil when
  power reaches it, a branch per path; the wire into each lit element is lit.
- **UI**: `src/app/LadderEditor.tsx` — rungs, editable comments, per-element
  chips (NO/NC toggle, Tag with a BOOL-Tag datalist, coil mode, box instance and
  parameters, remove), "+ parallel" and "+ contact in series" per path, a per-rung
  "Add…" menu that puts a contact in front of a closing coil and a new coil at the
  end, "+ Rung", and the lowered Structured Text in a `<details>`. A
  `Structured Text | Ladder` tab strip above the editor; the Ladder tab is
  disabled with a reason on every Lab whose logic is a sequence. A ladder that
  does not lower disables **Run Autograder** and says why.
- **Grading, replay and the reference run all use the lowered text** in ladder
  mode; the reference run loads the reference rungs.
- **Lab 1** carries `ladder: { starting, reference }`; `Lab` gained
  `ladder?: LabLadder`, the briefing gained a paragraph, and `progress.ts` saves
  the rungs and the editor mode (a malformed stored document falls back to the
  starting rungs).
- **Tests** — `src/station/ladder/ladder.test.ts` (32): lowering text, every
  refusal message, diagnostic→rung mapping, a lowered rung running on a real
  Station (branch OR, set/reset latch, TON in Sim Time, CTU into a rung),
  **Lab 1's reference rungs passing all 7 Cases and the starting rungs failing**,
  power flow, and the document edits. `src/app/progress.test.ts` grew to 8.
- **Docs**: `docs/ladder.md`; GLOSSARY +8 terms (Ladder diagram, Rung, Contact,
  Coil, Parallel branch, Power flow, Lowering, Box); README paragraph.
- **Browser check** on the built `dist` in Lightpanda (no WebGL, so the 3D view is
  absent by design): Ladder tab disabled on Lab 8 with its reason; Lab 1 opens one
  rung that lowers to `DoorOpenCmd := OpenBtn;`; the starting rungs grade
  "5 of 7 Test Cases failing."; adding a NC contact inserts it before the coil and
  typing `RobotHome` lowers to `DoorOpenCmd := OpenBtn AND NOT RobotHome;`;
  forcing `OpenBtn` and one Step lights one contact and one wire (the NC contact
  stays dark because `RobotHome` starts TRUE); clearing the coil Tag gives
  "Rung 1 has a coil with no Tag in it: a coil writes one BOOL.", disables the
  Autograder and shows the blocked line; **Watch the reference run** loads the
  three-contact rung and it grades **"All 7 Test Cases pass."**
- One real bug found by that browser pass and fixed: `LabPanel` was still being
  handed the textarea's Program in ladder mode, so the Autograder graded the
  starting Structured Text while the editor showed rungs. It now receives the
  lowered Program.
