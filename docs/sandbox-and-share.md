# Sandbox, plant faults and the share link

After the Labs there is one more entry in the Program picker: the **Sandbox**.
It is the whole Cell — every Tag, the SCADA tab, the MES panel, the plant-fault
table — with nothing graded.

## The Sandbox is a Lab with no Test Cases

No new machinery was written for it. `SANDBOX` (`src/station/lab/sandbox.ts`) is
a `Lab` whose `cases` is empty, so the editor, the loader, the Station, the 3D
Cell and the progress store needed no second path:

- **Nothing is graded** because there is nothing to grade: `LabPanel` hides the
  Autograder and the reference run when `lab.cases.length === 0`, and the button
  says "Load the worked Program" instead of "Starting Program".
- **It does not touch Lab progress** because progress is stored per Lab id
  (`fab-cell-lab:sandbox`), so the Sandbox has its own key and switching between
  it and a Lab reloads each one's own Program. `src/app/progress.test.ts` pins
  that, and the browser check confirmed both keys exist and Lab 1 came back
  untouched.
- **It is not in `LABS`**: `LABS` is the curriculum, in board order, and the CI
  rule (`grade.test.ts`) grades every Lab in it. The Sandbox lives in
  `PROGRAMS = [...LABS, SANDBOX]`, which is what `findLab` searches, so nothing
  that is graded sees it.
- **Its starting Program is Lab 8's reference** — the full bring-up, one wafer
  end to end — because "experiment after the Labs" should begin with a tool
  that runs. Press Run and it moves.
- **The MES panel is on** (`mes: true`), and the fault table is available in
  every Lab, not only here.

## The plant-fault table

The panel under the controls is the operator's fault table: six faults of the
**machine**, each a `PlantFault` of the same three kinds a Test Case writes —
no new kind exists for the UI.

| Fault | Tag | Kind |
| --- | --- | --- |
| Dock switch never closes | `DockInSensor` | `stuck-sensor` false |
| Clamp switch never closes | `ClampClosedSensor` | `stuck-sensor` false |
| Vacuum switch stuck on | `VacuumOk` | `stuck-sensor` true |
| Slit valve 8× slow | `SlitValveCmd` | `slow-valve` × 8 |
| Load-port door 4× slow | `DoorOpenCmd` | `slow-valve` × 4 |
| Chamber leak, 650 sccm | `PressureRaw` | `vacuum-leak` 650 sccm |

The list is data (`src/app/faults.ts`) and the test beside it
(`src/app/faults.test.ts`) **proves each entry does something to the machine**,
not merely that the Station accepts it: a stuck dock switch leaves the plate in
while the switch reads out, a stuck vacuum switch reports a wafer with nothing
commanded, a slow slit valve is late at 1 s and open by 5 s, a leak lifts the
chamber above the pressure the pump had reached. That test matters because
`station.inject` only checks the Tag is owned by *some* Mechanism and the number
is positive — a `slow-valve` on a mapper Tag would be accepted and silently do
nothing.

A fault is injected through the same protocol the rest of the UI speaks
(`{ type: 'inject' }` and `{ type: 'repair' }` on the session), reported back in
every state frame as `injections`, and the panel shows it lit with a **Repair**
button. Three things it deliberately does not do:

- **It does not tell the Program.** The Program sees Tags; a fault changes what
  the Mechanisms write and nothing else.
- **Repairing does not clear a latched alarm.** It fixes the machine; the
  Program still has to acknowledge what it latched, exactly as in Lab 8.
- **Reset clears every injected fault**, along with the Station's other state.

A fault the session cannot take (a Tag no Mechanism owns, a non-positive
factor) is caught in the session and refused; a bad message must not kill the
worker.

## The share link

A Program is text, so the link carries the text and nothing else:

```
https://ammarzaki1608.github.io/fab-cell-lab/#p=<base64url of the UTF-8 Program>
```

`src/app/share.ts` is four small functions — `encodeProgram`, `decodeProgram`,
`programFromHash`, `shareUrl` — and the rules they live by:

- **The hash never reaches a server.** That is the whole reason a static site
  can share a Program, and the reason no storage, account or database exists.
- **A link always opens in the Sandbox.** It carries a Program, not a Lab, so a
  stranger's Program cannot land in somebody's saved Lab progress.
- **The link wins over saved Sandbox progress, once.** On arrival the Program is
  loaded into the Station so the first press of Run runs it; then the hash is
  cleared with `history.replaceState`. A reload after that restores the learner's
  edits from the Sandbox's own progress rather than re-applying the old link
  over them.
- **The encoding is plain base64url of UTF-8, not compressed.** A Program is a
  few kilobytes; a readable `#p=…` is one you can see is yours, and it needs no
  async `CompressionStream`.
- **Stored and pasted values are untrusted.** `decodeProgram` refuses a length
  over 64 000 characters, anything outside the base64url alphabet, and bytes
  that are not UTF-8 (`TextDecoder` with `fatal: true`), returning `null` rather
  than throwing — the page falls back to an ordinary Sandbox session.

The **Copy link** button under the editor (Sandbox only) tries
`navigator.clipboard.writeText` and falls back to showing the link in a readonly
field for manual copying when the browser refuses, which it does on insecure
origins.

## What the browser check proved

Run on the built `dist` in Lightpanda (no WebGL, so the 3D pane is absent by
design):

- the picker offers eight Labs plus "Sandbox · the whole Cell, nothing graded";
- choosing it shows no Autograder button, the worked Lab 8 Program in the
  editor, the MES panel and the SCADA tab, and Sim Time advances after Load/Run;
- the fault table lists six faults, starts at "none in force", goes to "1 in
  force" with the right one lit and its button changed to Repair, and back;
- **Copy link** produces a URL whose fragment is only `#p=…`; opening that URL
  with a decoy already saved for the Sandbox shows the link's Program (not the
  decoy), says "opened from a shared link", has cleared the hash, loads with no
  Diagnostics, and still holds that Program after a reload;
- returning to Lab 1 shows Lab 1's own Program and its Autograder, with
  `fab-cell-lab:sandbox` and `fab-cell-lab:lab-1-efem-door-interlock` as separate
  stored keys.

`src/app/share.test.ts` covers the encoding (UTF-8 round trip, URL-safe
alphabet, an older hash replaced rather than appended, malformed and oversized
input refused); `src/app/session.test.ts` covers inject, repair and the refusal
that must not end a session.
