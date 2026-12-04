# 01: Walking skeleton: one Load Port door driven by a Structured Text Program

**What to build:** A link on GitHub Pages opens a 3D view of one Load Port door cylinder. The learner types a tiny BOOL-only Structured Text Program (e.g. `DoorOpen := OpenBtn AND NOT Interlock;`), presses Run, and the door opens and closes as they toggle input Tags in a Tag panel. The Station runs in a Web Worker on Sim Time at a fixed scan period. This proves every layer end to end: Front End → checked Program → Scan → Tag Table → Mechanism → renderer.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] Station loads Cell + Program text and returns either a checked Program or Diagnostics, headless, with no React/three.js/DOM imports
- [ ] BOOL Tags, assignment, AND/OR/NOT and parentheses work; unknown Tag names produce Diagnostics with a location
- [ ] Each Scan latches inputs, executes, publishes outputs, then steps Mechanisms, in that order
- [ ] The door Mechanism follows a Motion Profile on Sim Time (not wall-clock) and the renderer shows it moving
- [ ] A Station-level test drives an input Tag, steps Scans, and asserts the output Tag and door-position Tag
- [ ] A dependency rule in CI fails the build if the Station imports React, three.js or the DOM
- [ ] CI runs tests and deploys the static build to GitHub Pages; the page loads at https://ammarzaki1608.github.io/fab-cell-lab
