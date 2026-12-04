# 10: Lab 5: E10 State machine and MES Panel

**What to build:** An MES Panel lets the host issue carrier-in, recipe-select and start-lot, and shows the equipment's E10 State. The learner writes the E10 State machine that reacts to host requests and equipment conditions. Recipes are named presets of Tag setpoints.

**Blocked by:** 03 (Typed Structured Text with inline Diagnostics), 05 (Autograder and Lab 1)

**Status:** ready-for-agent

- [ ] MES Panel writes host request Tags and reads the E10 State Tag only (no direct Station access)
- [ ] E10 State is an enumerated Tag with the six SEMI E10 states
- [ ] Recipe selection writes its setpoint preset to Tags
- [ ] Lab 5 Test Cases cover Standby→Productive on start-lot, Productive→Standby on completion, and Unscheduled Downtime on a fault Tag
- [ ] Works without any 3D Mechanism work beyond ticket 01
