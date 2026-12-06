# 04: Standard function blocks with instance semantics

**What to build:** The learner can declare instances of TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD, SR and RS and use them as on a real PLC. Timers follow Sim Time, so slowing the slider visibly slows a timer.

**Blocked by:** 03 (Typed Structured Text with inline Diagnostics)

**Status:** done (external runtime cross-check deferred to 08)

- [x] Each standard FB is declared as an instance with its own retained state across Scans
- [x] TON/TOF/TP timing tests on Sim Time: outputs change on the first Scan at or after PT, and ET is correct
- [x] Edge triggers fire for exactly one Scan; counters respect PV, reset and load
- [x] Inspector shows FB instance members (Q, ET, CV) as Tags
- [ ] Behaviour cross-checked against OpenPLC/MATIEC for at least the timer FBs, recorded as test cases
      _Derived from IEC 61131-3 Part 2 and MATIEC's generated code and recorded in `docs/fb-conformance.md`; running an OpenPLC binary beside us needs a runtime and is deferred to ticket 08._
