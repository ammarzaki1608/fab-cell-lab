# 12: Lab 7: chamber pressure scaling and PID

**What to build:** The chamber pump lowers pressure over Sim Time according to a Process Model. The learner scales the raw analog input to engineering units and closes a PID loop on a throttle valve to hold a Recipe setpoint.

**Blocked by:** 11 (Lab 6)

**Status:** done

- [x] Pumpdown Process Model (first-order with valve-dependent conductance) produces a raw INT analog input
- [x] PID function block available with documented parameters
- [x] Test Cases: scaling correct within tolerance, setpoint reached within a time limit, overshoot below a bound
- [x] Pressure shown on a gauge in 3D

## What shipped

- **`src/station/mechanisms/vacuum.ts`** — `dp/dt = (Q_gas − S_eff·(p − p_base))/V`, `S_eff = pumpSpeed · throttle²` (a throttle's conductance falls with the square of its travel), pump spin-up, gas ramp, a 300 ms throttle lag and a 250 ms gauge filter. Publishes `ChamberPressure` (hidden), `PressureRaw`, `PumpSpeed`, `PumpReady`, `GasFlow`, `ThrottlePosition`. A faulted pump stops pumping whatever `PumpCmd` says.
- **Live zero** — the card is 5530…27648 counts over 4…20 mA, so zero pressure is not zero counts and a broken wire reads below the live zero. `PressureRaw` starts at 18801 (6 mbar).
- **`PID` in the function-block library** — `KP`, `TI`, `TD`, `OUT_MIN/OUT_MAX`, `MAN`/`MAN_OUT`, `REV`; members `OUT`, `ERR`, `TERM_P/I/D`, `SAT`. Derivative on the measurement, anti-windup by holding the integral inside the output's range, `SAT` comparing against the *wanted* integral, and a bumpless manual transfer that parks the integral at `MAN_OUT − P − D`.
- **Two new Expectation kinds** — `approaches` (`value`, `tolerance`, `withinMs`, optional `forMs`) and `max` (`limit`, `forMs`), graded and replayed, because analog verdicts are "settled in a band" and "never left the window", not "equalled".
- **`hidden` Tags** — `ChamberPressure` exists for the Grader and the replay and is refused by the checker with the reason, so a Program cannot skip the card and the scale.
- **Lab 7** `src/station/lab/lab7.ts` — 7 briefing paragraphs, 15 allowed Tags, 5 Cases. Reference 5/5, starting 0/5. Tuning teeth: wrong scale, forgotten live zero, direct action, proportional only, overshoot, sluggish, gas without a pump, a fault handler that never reports.
- **A 3D gauge** on the operator panel (`src/app/scene/gauge.ts`), log-scaled over 0.01…10 mbar, wired to the learner's `PressureMbar`.
- **Docs** — `docs/chamber-pressure.md` (plant, card, block, the measured tuning table, what is not modelled); 13 GLOSSARY terms; `docs/lab-authoring.md` rows for `approaches` and `max`.

