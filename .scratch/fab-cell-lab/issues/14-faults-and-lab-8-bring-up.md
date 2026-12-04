# 14: Fault injection and Lab 8: full tool bring-up

**What to build:** Faults (stuck sensor, slow valve, vacuum leak) can be injected per Mechanism. Lab 8 asks the learner to run the whole tool, from OHT delivery to a processed wafer back in the FOUP, and recover correctly from an injected Fault via the alarm.

**Blocked by:** 09 (Lab 4), 12 (Lab 7), 13 (SCADA tab)

**Status:** ready-for-agent

- [ ] Station supports injecting and clearing Faults; Faults are deterministic on Sim Time
- [ ] Lab 8 Test Cases run the full flow and inject at least three different Faults
- [ ] Correct recovery requires an alarm, a safe state, operator acknowledge and resume
- [ ] Reference solution passes; starting Program fails
