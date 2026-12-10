# Arrays and loops

Lab 4 is the first Lab where a **Program** has to remember more than a few flags: 25 slots of a **FOUP**, each one a BOOL. This is the syntax, and the two mistakes that cost the most in a real cell.

## Declaring an array Tag

A Tag is an array when it carries `arrayLength`, and it is 1-based when it also carries `arrayFrom`:

```ts
{ name: 'SlotMap', type: 'BOOL', direction: 'out', arrayLength: 25, arrayFrom: 1 }
```

That declaration is the IEC `ARRAY[1..25] OF BOOL`, and the Tag table writes it that way. A `BOOL` array stores real booleans, not numbers, so `SlotMap[3] := TRUE` puts a boolean in a slot that can be used in an `IF` with no cast:

```iecst
IF SlotMap[MapSlot] THEN
  (* slot MapSlot holds a wafer *)
END_IF;
```

Arrays with no `arrayFrom` start at 0, which is where most C-shaped languages put them. Both are legal; a **FOUP** is not, so `SlotMap` is `arrayFrom: 1`, and a write to `SlotMap[0]` is refused with:

> Index 0 is outside 'SlotMap', which runs from 1 to 25. A FOUP has slots 1 to 25; there is no slot 0.

An index outside the bounds is a fault, never a silent write to a neighbouring slot. A map with one slot quietly wrong is worse than a fault: the robot picks a wafer that is not there.

## The FOR loop

```iecst
FOR MapIndex := 1 TO 25 DO
  SlotMap[MapIndex] := FALSE;
END_FOR;
```

- The loop variable is an `INT` **Tag**, not a local. VAR blocks accept function block instances only, so a counter that must exist during a loop lives in the Tag table. That is also where an HMI would want it.
- The bounds are evaluated once, on entry — but the counter is re-read **from the Tag** every iteration, because that is where it lives. So a body that writes `MapIndex` really does change the loop: `MapIndex := 25;` inside the body ends it. That is a hazard in a language without locals, and it is also the escape hatch for a loop that wants to stop early.
- `BY` is supported and must not be 0: `FOR i := 25 TO 1 BY -1 DO` walks a carrier backwards.
- The body runs to the `END_FOR`; there is no `BREAK`, by design.
- Runaway protection is a fault, not a freeze: 10 000 iterations of one loop, 200 000 statements in a Scan, then `RuntimeFault` with the line number, and Sim Time stops advancing at that Scan.

## Mistake 1: counting readings instead of wafers

The mapping sensor sweeps 25 slots over the door's 800 ms of travel, so it sits on each slot for about 32 ms — three Scans at 10 ms. So:

```iecst
(* wrong *)
IF MapWafer THEN
  SlotMap[MapSlot] := TRUE;
  WaferCount := WaferCount + 1;
END_IF;
```

counts every wafer as many times as the sensor looked at it. A full carrier comes out as 50+ wafers and nobody notices until the robot is asked for slot 26.

The fix is one word of state, and the array is the state:

```iecst
IF MapSlot > 0 AND MapWafer AND NOT SlotMap[MapSlot] THEN
```

The first reading at a slot records and counts; the rest see the map already set and do nothing. No extra Tag, and the guard is self-documenting: *record it if it is not already recorded*.

This is edge detection on a signal that arrives as a level. The engine has `R_TRIG` for exactly this, but an array makes a per-slot edge detector unnecessary — the array element *is* the memory of the last edge.

## Mistake 2: never clearing the map

```iecst
IF MapSlot = 1 THEN
  FOR MapIndex := 1 TO 25 DO
    SlotMap[MapIndex] := FALSE;
  END_FOR;
  WaferCount := 0;
END_IF;
```

Clear at the **start** of a sweep, not the end. Clearing at the end looks identical for the first carrier and is wrong for the second: if the unload step faults before the clear, or the next carrier arrives on a sweep the Program did not expect, the map stays as the previous carrier left it. The array is only the memory of *this* carrier if something makes it so.

The Case that catches this runs the port twice with two different carriers, which needs a Test-Case step the earlier Labs did not have:

```ts
{ kind: 'foup', content: { slots: [2, 9], skewed: null }, note: 'a different carrier arrives' }
```

The test machine holds the OHT and the port, so a carrier swap at a fixed point in the sequence is all it takes to prove a Program maps carriers rather than accumulating them.

## Watched, not assumed

`WaferCount` is not what the array says: it is what the sensor said, counted once per slot. A Program can hold a correct-looking 25-element map and a wrong count, and both matter — the map goes to the robot's pick list, the count goes to the MES. Lab 4's Cases check the array element by element *and* the count, which is why `Expectation.equals` now accepts an array and an `index`:

```ts
{ kind: 'equals', tag: 'SlotMap', index: 13, value: true }
{ kind: 'equals', tag: 'SlotMap', value: fullMap }
```

Indexed checks name the slot in the failure — `SlotMap[13]: expected TRUE, actual FALSE` — because "the map is wrong" is not a debugging instruction.

## What this Lab is not

- Not a map of a real 25-slot FOUP with a real sensor's noise: the sweep is kinematic and the readings are exact.
- Not the full SEMI E15/E47 slot-detection geometry — a cross-slotted wafer is flagged at the slot it starts in, by convention of this machine, so the Program needs no memory of the previous reading. A real mapping sensor reports a pattern; you reconstruct it with the same array.
- Not the carrier-ID or recipe lookup: `CarrierReady` is the handover to the robot, not to the MES.
