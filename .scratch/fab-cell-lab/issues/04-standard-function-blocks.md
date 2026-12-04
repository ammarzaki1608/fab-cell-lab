# 04: Standard function blocks with instance semantics

**What to build:** The learner can declare instances of TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD, SR and RS and use them as on a real PLC. Timers follow Sim Time, so slowing the slider visibly slows a timer.

**Blocked by:** 03 (Typed Structured Text with inline Diagnostics)

**Status:** ready-for-agent

- [ ] Each standard FB is declared as an instance with its own retained state across Scans
- [ ] TON/TOF/TP timing tests on Sim Time: outputs change on the first Scan at or after PT, and ET is correct
- [ ] Edge triggers fire for exactly one Scan; counters respect PV, reset and load
- [ ] Inspector shows FB instance members (Q, ET, CV) as Tags
- [ ] Behaviour cross-checked against OpenPLC/MATIEC for at least the timer FBs, recorded as test cases
