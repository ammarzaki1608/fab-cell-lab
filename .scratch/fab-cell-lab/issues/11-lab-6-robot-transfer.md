# 11: Lab 6: Slit Valve and wafer transfer

**What to build:** The Transfer Robot picks a wafer from the open FOUP, passes it through the Aligner, opens the Slit Valve and places the wafer in the Process Chamber, then returns it. The learner sequences it with interlocks (never move through a closed Slit Valve) and timeouts.

**Blocked by:** 04 (Standard function blocks with instance semantics), 06 (Realism pass), 08 (Lab 3)

**Status:** ready-for-agent

- [ ] Transfer Robot (2-axis + vacuum gripper), Aligner and Slit Valve Mechanisms with Motion Profiles
- [ ] Robot moves to named stations by command Tags; in-position and vacuum-ok are input Tags
- [ ] Test Cases: full round trip, Slit Valve interlock respected, vacuum lost mid-move raises alarm and stops
- [ ] Wafer is visibly carried along the path
