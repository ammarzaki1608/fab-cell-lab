# The chamber, the gauge and the loop

Every Lab until this one has been digital: a sensor is a switch, and a Program
reads `BOOL`s. A real tool is mostly analog, and the two jobs that come with
analog I/O are what Lab 7 is about. This page is about how the plant, the card
and the controller actually work.

## The plant

The chamber is gas in, a pump out, and a throttle valve between them:

```
        process gas (MFC)                 throttle            pump
   ───────────────────►  [ chamber, V ] ──────/ ──────►  [ 40 L/s ]
                              p
```

The model is the one a vacuum engineer writes on a napkin:

```
dp/dt = ( Q_gas − S_eff · (p − p_base) ) / V
```

| Symbol | Value here | What it is |
|---|---|---|
| `V` | 40 L | Chamber volume. A single-wafer etcher is roughly this. |
| `S_eff` | `pumpSpeed · 40 L/s · c²` | Effective pumping speed at the chamber. |
| `c` | 0 … 1 | Throttle travel, from the `ThrottleCmd` percentage. |
| `Q_gas` | 300 sccm | What the process gas valve admits. 1 sccm = 0.0127 mbar·L/s. |
| `p_base` | 0.001 mbar | Leak and backstreaming: the pump cannot go lower. |

Two things fall out of that equation, and they are the whole story:

- **With no gas the chamber pumps down exponentially**, with a time constant
  `τ = V / S_eff`. That is why a pumpdown takes seconds rather than milliseconds,
  and why the first thing a Program must do is wait for the pump.
- **With gas flowing it settles where supply and removal balance**:
  `p = p_base + Q_gas / S_eff`. That pressure is a *function of the valve
  position* — the throttle is not a switch, it is the actuator.

### The throttle is a reverse actuator

Conductance falls with the **square** of the valve's travel, so the useful range
of a throttle is the top half of its stroke:

| Throttle | `S_eff` | Pressure with 300 sccm |
|---|---|---|
| 100 % | 40 L/s | 0.096 mbar |
| 60 % | 14.4 L/s | 0.265 mbar |
| 50 % | 10 L/s | 0.381 mbar |
| 30 % | 3.6 L/s | 1.06 mbar |

Opening the valve *lowers* the pressure. A loop whose output rises when its
measurement rises needs to know that, and the PID says so with `REV := TRUE`
instead of hiding a minus sign in the gain. This is what "reverse acting" means
on every controller ever made, and getting it wrong runs the pressure away from
the setpoint, which is exactly what the Lab's second Case checks.

### The actuator lags

The throttle is a servo with a first-order lag (`throttleLagMs`, 300 ms), the
gas valve ramps (`gasRampMs`, 1.5 s) and the pump spins up (`pumpSpinUpMs`,
600 ms). Those lags are not decoration: a plan that is fast enough to ignore its
actuators makes tuning a formality, and the Lesson here is that it is not.

## The card, and the live zero

The PLC never sees a pressure. It sees counts:

```
pressure ──► transmitter ──4..20 mA──► input card ──► PressureRaw (INT) ──► your scaling ──► PressureMbar
```

A 4–20 mA loop is **live zero**: the transmitter idles at 4 mA, not 0. On a
Siemens-style card that reads 0 … 27648 counts over 0 … 20 mA, so:

| Pressure | Current | Counts |
|---|---|---|
| 0 mbar | 4 mA | 5530 |
| 6 mbar | 13.6 mA | 18801 |
| 10 mbar | 20 mA | 27648 |

The scale is therefore **two** numbers, and both matter:

```
PressureMbar := (REAL(PressureRaw) - 5530.0) * 10.0 / 22118.0;
```

`22118` is `27648 − 5530`: the counts the transmitter spends on its ten
millibars. Forget the offset and every reading is 2 mbar high at six; forget the
span and it is 6.8; forget both and the loop is regulating 18801.

The live zero is also a diagnostic. A broken wire reads **0** counts, which is
*below* 4 mA, so a Program that subtracts the offset reads −2.5 mbar — a pressure
that cannot exist, and a much better alarm than a plausible zero.

## The PID block

`PID` is in `src/station/lang/fb.ts`, executed once per Scan with a `REAL` gain
and `REAL` times in seconds.

```
Loop(IN := PressureMbar, SETP := PressureSetpoint, KP := 60.0, TI := 2.0, TD := 0.0,
     OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := FALSE, REV := TRUE);
ThrottleCmd := Loop.OUT;
```

| Parameter | Meaning |
|---|---|
| `IN` | The measurement — the process variable, in engineering units. |
| `SETP` | The setpoint, same units. |
| `KP` | Proportional gain: output units per unit of error. |
| `TI` | Integral time in seconds. `0` disables the integral. |
| `TD` | Derivative time in seconds. `0` disables the derivative. |
| `OUT_MIN`, `OUT_MAX` | The valve's travel. The output never leaves it. |
| `MAN`, `MAN_OUT` | Manual mode and the position to hold. |
| `REV` | `TRUE` for a reverse actuator (open = more), `FALSE` for direct. |

| Member | What it shows |
|---|---|
| `OUT` | The clamped output: the valve position to command. |
| `ERR` | The error the output was computed from. |
| `TERM_P`, `TERM_I`, `TERM_D` | Each term, so you can see which one is doing the work. |
| `SAT` | The controller is at a stop: it wanted something the valve cannot do. |

The arithmetic per Scan, with `e = REV ? IN − SETP : SETP − IN`:

```
P = KP · e
I = I + KP · e · Δt / TI          (held inside the range OUT can use)
D = −KP · TD · ΔIN / Δt           (on the measurement, never on the error)
OUT = clamp(P + I + D, OUT_MIN, OUT_MAX)
```

Three decisions in there are worth knowing, because each one is a real failure
mode that has cost real fabs real wafers:

**The derivative acts on the measurement, not the error.** Differentiating the
error means a setpoint step — an operator typing a new recipe number — arrives at
the valve as a spike proportional to the size of the step. Differentiating the
measurement means the same step only moves `P` and `I`, and `D` waits until the
process actually starts to move. That is why `TERM_D` is the sensor's speed, not
the error's.

**The integral is clamped to what the output can use.** An integral the valve has
no room for is an integral that must be unwound before the loop responds again,
so the loop appears to ignore the operator long after the disturbance has gone.
Holding `I` inside `[OUT_MIN − P − D, OUT_MAX − P − D]` means the loop comes off
its stop on the next Scan.

**`SAT` compares against the *wanted* integral, not the sum.** Once `I` is held
on the bound, the sum is exactly at the limit and comparing the sum would report
"free" for a thoroughly saturated loop. The block compares what the integral
wanted against what it got.

**Manual is bumpless.** While `MAN` is true the output is `MAN_OUT` and the
integral is *parked* at `MAN_OUT − P − D`. Handing the valve back to the loop
therefore moves nothing: the first automatic Scan adds one Scan of integral to a
sum that already equals the manual position. A controller that snapped to
`KP · e` on the handover would slam the valve, and a recipe that pre-positions a
throttle is relying on exactly this.

> **A function block keeps what the last call gave it.** Parameters are stored
> per instance, so a call that omits `MAN` inherits the previous call's `MAN`.
> The reference Program's manual step and its automatic step are separate
> `CASE` branches, so both set `MAN` explicitly. Leaving it out leaves the loop
> in manual for the rest of the lot, at a fixed throttle, quietly holding the
> wrong pressure — the most instructive bug in the Lab.

## Why the reference is tuned the way it is

`KP := 60, TI := 2.0` came from measurement, not taste. Every number below is a
probe run on this plant: the program pumps down, pre-positions the throttle at
60 %, admits gas and closes the loop, then `ChamberPressure` is sampled every
100 ms for 30 s.

| `KP` | `TI` | Peak | In band ±0.015 | At 30 s | Verdict |
|---|---|---|---|---|---|
| 60 | 2.0 | **0.306** | **12.2 s** | 0.300 | the reference |
| 20 | 2.0 | 0.299 | 15.9 s | 0.299 | works, lazily |
| 120 | 4.0 | 0.298 | 18.2 s | 0.298 | works, right on the deadline |
| 8 | 6.0 | 0.269 | never | 0.269 | too sluggish: never arrives |
| 5 | 10.0 | 0.265 | never | 0.265 | idles three hundredths low |
| 400 | 0 (P only) | 0.186 | never | 0.165 | offset it can never close |
| 200 | 0.5 | 0.419 | 8.1 s | 0.305 | overshoots the recipe window |
| 60 | 0.2 | 0.463 | 8.1 s | 0.381 | overshoots *and* never settles |

What that table says, and what it does not:

- **Overshoot is set by `TI`, not by `KP`.** `KP` 200 and `KP` 60 both overshoot
  badly when `TI` is short, and the *worst* peak is the reference gain with
  `TI := 0.2`. The integral is what carries the loop past the answer.
- **A large `KP` with no integral does not overshoot at all** — it stops short,
  at the pressure where its proportional term balances. Measured 0.165 at
  `KP` 400. That is the classic offset, and it is why the integral exists.
- **A small gain is not the safe choice.** `KP` 8 / `TI` 6 is stable, quiet and
  useless: it climbs to 0.269 and stays there. Nothing in the plant objects; only
  the deadline does.
- **The starting transient dominates everything.** That is why the reference
  pumps down *past* the setpoint, pre-positions the throttle in manual, and only
  then closes the loop. Regulation is what happens after the transient; a Lab
  that measured only the transient would be grading the pump, not the Program.

The two failure directions the Cases grade are therefore genuinely different
mistakes: `holds-the-setpoint` punishes a loop that is slow or offset (a lot
someday waits), and `no-overshoot` punishes a loop that is abrupt (a wafer
someday etches at the wrong pressure).

## What is not modelled

- **Molecular flow.** The model is a first-order plant with a lumped conductance.
  Real chamber pumpdown is a different curve below about 1e-3 mbar (transition and
  molecular regimes, outgassing, and a pump whose speed depends on inlet
  pressure). This chamber's `p_base` is a constant, not a curve.
- **Gas composition and plasma.** Gas is one lumped `Q_gas`. An etch chamber's
  real pressure loop fights a plasma load that changes with RF power.
- **Valve non-linearity beyond the square law.** No hysteresis, no stiction, no
  seat leakage.
- **A scaled-down tool.** A real 300 mm etcher pumps from atmosphere for minutes
  and holds tenths of a millibar with a turbo pump; this one is sized so a
  pumpdown fits inside a Lab.

The gauge on the operator panel is driven by **`PressureMbar`** — your scaled
value — and not by the chamber. A dial that always told the truth would never
teach anyone to scale a card. `ChamberPressure` exists, is the simulator's own
record, and is hidden from the Tag table and rejected by the checker with a
reason.
