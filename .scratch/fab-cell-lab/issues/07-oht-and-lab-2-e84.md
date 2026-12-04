# 07: OHT and Lab 2: E84 Handoff

**What to build:** An OHT vehicle runs along an overhead rail segment, stops above a Load Port and lowers a FOUP on its hoist. The learner programs the Load Port side of a simplified E84 Handoff so the FOUP is set down only when it is safe, with timeouts.

**Blocked by:** 04 (Standard function blocks with instance semantics), 05 (Autograder and Lab 1), 06 (Realism pass)

**Status:** ready-for-agent

- [ ] OHT vehicle, rail and hoist Mechanisms with Motion Profiles; FOUP set down and picked up visibly
- [ ] Load Port placement and carrier-present sensors as input Tags
- [ ] Simplified E84 signals: active VALID, CS_0, TR_REQ, BUSY, COMPT; passive L_REQ, U_REQ, READY, HO_AVBL, ES
- [ ] OHT side is scripted by the Cell; the learner writes the passive (Load Port) side
- [ ] Lab 2 Test Cases cover a normal load, a normal unload, a handoff timeout, and ES (emergency stop) dropping mid-handoff
- [ ] Briefing states it is a teaching subset of SEMI E84, not compliant
