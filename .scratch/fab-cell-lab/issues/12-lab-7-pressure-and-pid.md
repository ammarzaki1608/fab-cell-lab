# 12: Lab 7: chamber pressure scaling and PID

**What to build:** The chamber pump lowers pressure over Sim Time according to a Process Model. The learner scales the raw analog input to engineering units and closes a PID loop on a throttle valve to hold a Recipe setpoint.

**Blocked by:** 11 (Lab 6)

**Status:** ready-for-agent

- [ ] Pumpdown Process Model (first-order with valve-dependent conductance) produces a raw INT analog input
- [ ] PID function block available with documented parameters
- [ ] Test Cases: scaling correct within tolerance, setpoint reached within a time limit, overshoot below a bound
- [ ] Pressure shown on a gauge in 3D
