import { efemCell } from '../cells/efem'
import type { Lab } from './types'

/**
 * Lab 8: fault injection and full tool bring-up.
 *
 * The capstone. Every module in the Cell now has to work at the same time, on
 * one wafer, in one sequence — and the sequence has to survive the three faults
 * that bring-up engineers actually spend their nights on:
 *
 * - **A sensor that lies.** The machine is fine and the switch says otherwise.
 *   Nothing in the code can make the switch honest, so the Program's only
 *   defence is that it does not wait forever.
 * - **A valve that is slow.** Not broken: late. A Program with no deadline
 *   cannot tell the difference between late and never.
 * - **A chamber that leaks.** The pump reaches an equilibrium above the recipe
 *   pressure and the recipe never starts. From inside the sequence this looks
 *   exactly like the two above: something you were waiting for did not happen.
 *
 * Which is the whole lesson: a bring-up sequence is not a longer sequence, it is
 * a sequence that admits it can be wrong. Alarm, safe state, acknowledge,
 * resume — and a resume that reads the world instead of remembering it.
 */

const BRIEFING = [
  'A bring-up is the night a tool gets turned on for the first time. Every module works on its own by now; what nobody knows is whether they work in one order, on one wafer, with one alarm. That is what this Lab grades: an OHT delivers a carrier, the port clamps, docks and opens it, the mapper counts what is inside, the robot takes a wafer to the aligner, into the chamber, through the process, and back into the carrier — and the carrier goes back to the OHT.',
  'The three faults a bring-up engineer loses sleep over are all here, and none of them is a fault of your Program: `stuck-sensor` makes a switch lie while the machine keeps moving, `slow-valve` makes a valve take eight times as long to travel, and `vacuum-leak` admits gas nobody asked for so the pump settles above the recipe pressure. Control logic never sees the fault itself. It only ever sees the consequence through Tags — a switch that disagrees with the position, a wait that runs out.',
  'Which is why the answer to all three is one thing, done properly: **every wait needs a deadline**. A `TON` on the step you are waiting in is not a timer to make the sequence feel finished; it is your only evidence that reality has stopped agreeing with you. Without one a stuck sensor is indistinguishable from a machine that is merely slow.',
  'What a fault must do is a protocol, not a reaction: raise an alarm and latch it, put the tool in a safe state where nothing is commanded, wait for an operator to acknowledge, and resume. Four things, in order, and the second one is the one Programmers get wrong: dropping the last command is not a safe state, because a step three Scans later will command something else. The safe state here is structural — every command is dropped at the top of the Scan and only a step that explicitly needs it raises it again, so a fault that redirects the sequence to a step that commands nothing leaves the tool with nothing commanded.',
  'Acknowledge is not repair. Fixing the machine must not clear the alarm on its own, or the alarm is only an indicator and the operator never learns what happened. It is also not permission to guess: when the operator resumes, your sequence does not know where the tool stopped — was the dock in, the door open, the wafer in the chamber? Start again at step 0, and make step 0 read the switches. That is the one place where the honest record of where the tool is writes itself.',
  'The grades: the golden route completes with no fault; then the same route survives a dock sensor that never closes, a slit valve that is eight times slow, and a chamber that will not pump below the recipe pressure — each one ending in an alarm, a safe tool, a repaired machine, an acknowledged alarm and a run that finishes.',
]

const STARTING = `(* Lab 8 — a starting program for the bring-up.

   It gets a carrier delivered and clamps it, then waits for each thing with no
   deadline of any kind and no alarm anywhere. With the machine working that is
   barely enough. With one sensor lying it waits for ever. *)

ToolStep := 0;
ToolFault := FALSE;
ToolDone := FALSE;
ProcessDone := FALSE;
WaferHome := FALSE;
L_REQ := FALSE;
U_REQ := FALSE;
ClampCmd := FALSE;
DockCmd := FALSE;
DoorOpenCmd := FALSE;
PumpCmd := FALSE;
GasOn := FALSE;
ThrottleCmd := 100.0;
RobotStationCmd := Home;
VacuumCmd := FALSE;
AlignerStart := FALSE;
SlitValveCmd := FALSE;
READY := DoorClosedSensor AND NOT ES;
HO_AVBL := READY;

IF ToolStart AND NOT CarrierPresent THEN
  L_REQ := TRUE;
END_IF;
`

const REFERENCE = `(* Lab 8 reference — one tool, one sequence, and a way back from a fault.

   Four decisions carry this Program:

   1. One step number for the whole tool. Clamp, dock, map, robot, aligner,
      chamber and unload are one route, so there is one place that decides what
      happens next, and the SCADA page has one thing to show.
   2. Every command is dropped at the top of the Scan and re-asserted only by
      the step that needs it. That is where the safe state comes from: a fault
      redirects the sequence to a step that commands nothing, and nothing is
      commanded. No separate shut-down routine to get wrong.
   3. Every wait has a deadline. A stuck sensor, a slow valve and a leaking
      chamber look identical from inside a sequence — the thing you are waiting
      for did not happen — so each wait carries a watchdog, and a watchdog that
      trips raises the alarm.
   4. Recovery restarts at step 0, and step 0 reads the world instead of
      remembering it. After a fault the tool is half way through its route with
      a wafer somewhere inside it, and only the switches know where. *)
VAR
  PressurePid : PID;
  ClampTimer : TON;
  DockTimer : TON;
  DoorTimer : TON;
  MapTimer : TON;
  PickTimer : TON;
  ArmTimer : TON;
  ValveTimer : TON;
  PumpdownTimer : TON;
  ProcessTimer : TON;
  PrepositionTimer : TON;
  SettleTimer : TON;
  CollectTimer : TON;
END_VAR

(* 1. The instrument: counts on a live-zero loop, in millibar. *)
PressureMbar := (REAL(PressureRaw) - 5530.0) * 10.0 / 22118.0;

(* 2. Nothing is commanded unless a step below asks for it — but two actuators
   are the exception that proves the rule, because their safe state is not
   "off". A valve's safe state is closed; a gripper's safe state is whatever it
   is already holding. Releasing mid-air drops a wafer on the floor, and the
   loss then latches an alarm that no operator can clear. So the arm holds its
   station and the vacuum holds its wafer, and only the steps that *place* a
   wafer let go. *)
L_REQ := FALSE;
U_REQ := FALSE;
ClampCmd := FALSE;
DockCmd := FALSE;
DoorOpenCmd := FALSE;
RobotStationCmd := RobotAtStation;
VacuumCmd := VacuumOk;
AlignerStart := FALSE;
SlitValveCmd := FALSE;
PumpCmd := FALSE;
GasOn := FALSE;
ThrottleCmd := 100.0;

(* 3. The carrier handshake. The port asks for a carrier only when it has none
   and is not faulted, and is available on exactly the same terms. *)
READY := DoorClosedSensor AND NOT ES AND NOT ToolFault;
HO_AVBL := READY;

(* 4. The map belongs to the door, not to a step: it sweeps while the door opens
   and the bookkeeping runs every Scan. A sweep starts at slot 1, so clearing
   there is what makes the second carrier's map the second carrier's. *)
IF MapSlot = 1 THEN
  FOR MapIndex := 1 TO 25 DO
    SlotMap[MapIndex] := FALSE;
  END_FOR;
  WaferCount := 0;
  MapCross := FALSE;
  MapDone := FALSE;
END_IF;

(* The sensor sits on a slot for several Scans, so the array is the memory: a
   slot is recorded, and counted, only the first Scan it reads as occupied. *)
IF MapSlot > 0 AND MapWafer AND NOT SlotMap[MapSlot] THEN
  SlotMap[MapSlot] := TRUE;
  IF MapSkewed THEN
    MapCross := TRUE;
  ELSE
    WaferCount := WaferCount + 1;
  END_IF;
END_IF;

IF MapSweepDone THEN
  MapDone := TRUE;
END_IF;

(* 5. Watchdogs. Only the live step's timers run, and each one is the question
   "how long can this honestly take?" — not how long it takes on a good day. *)
ClampTimer(IN := ToolStep = 20 OR ToolStep = 260, PT := T#3s);
DockTimer(IN := ToolStep = 30 OR ToolStep = 250, PT := T#4s);
DoorTimer(IN := ToolStep = 40 OR ToolStep = 240, PT := T#3s);
MapTimer(IN := ToolStep = 50, PT := T#5s);
PickTimer(IN := ToolStep = 60 OR ToolStep = 100 OR ToolStep = 190, PT := T#2s);
ArmTimer(IN := ToolStep = 70 OR ToolStep = 200 OR ToolStep = 220, PT := T#4s);
ValveTimer(IN := ToolStep = 110 OR ToolStep = 180, PT := T#2s);
PumpdownTimer(IN := ToolStep = 150, PT := T#12s);
ProcessTimer(IN := ToolStep = 170, PT := T#25s);
CollectTimer(IN := ToolStep = 270, PT := T#8s);

(* 6. The alarm. A wafer on the floor, an arm in a wall and a tripped pump are
   facts about the tool; a watchdog is evidence that a wait is not going to end.
   All of them latch: a latched alarm is a record, not a state of the plant. *)
IF WaferLost OR RobotBlocked OR PumpFault THEN
  ToolFault := TRUE;
END_IF;
IF ClampTimer.Q OR DockTimer.Q OR DoorTimer.Q OR MapTimer.Q OR PickTimer.Q
   OR ArmTimer.Q OR ValveTimer.Q OR PumpdownTimer.Q OR ProcessTimer.Q
   OR CollectTimer.Q THEN
  ToolFault := TRUE;
END_IF;

IF ToolFault THEN
  ToolStep := 900;
END_IF;

(* 7. The route. *)
CASE ToolStep OF
  0: (* Idle, and the only step that can be entered from anywhere. It decides
        from the switches, because after a fault memory would be a guess. *)
    IF ToolStart THEN
      IF WaferHome THEN
        (* The wafer is already home: all that is left is the port. *)
        IF DoorClosedSensor AND DockOutSensor AND ClampOpenSensor AND NOT CarrierPresent THEN
          ToolStep := 280;
        ELSIF NOT DoorClosedSensor THEN
          ToolStep := 240;
        ELSIF NOT DockOutSensor THEN
          ToolStep := 250;
        ELSIF NOT ClampOpenSensor THEN
          ToolStep := 260;
        ELSE
          ToolStep := 270;
        END_IF;
      ELSIF NOT CarrierPresent THEN
        ToolStep := 10;
      ELSIF NOT ClampClosedSensor THEN
        ToolStep := 20;
      ELSIF NOT DockInSensor THEN
        ToolStep := 30;
      ELSIF NOT DoorOpenSensor THEN
        ToolStep := 40;
      ELSIF NOT MapDone THEN
        ToolStep := 50;
      ELSIF ChamberWaferPresent THEN
        IF ProcessDone THEN
          ToolStep := 180;
        ELSE
          ToolStep := 140;
        END_IF;
      ELSIF ProcessDone THEN
        IF VacuumOk THEN
          ToolStep := 200;
        ELSE
          ToolStep := 220;
        END_IF;
      ELSIF AlignerWaferPresent THEN
        ToolStep := 90;
      ELSIF VacuumOk THEN
        (* On the blade: on its way in if it has been aligned, and back to the
           chuck if it has not. The aligner's own flag answers which. *)
        IF AlignerDone THEN
          ToolStep := 110;
        ELSE
          ToolStep := 70;
        END_IF;
      ELSE
        ToolStep := 60;
      END_IF;
    END_IF;

  10: (* Ask the OHT for a carrier, and take it because it is there. *)
    L_REQ := TRUE;
    IF CarrierPresent THEN
      ToolStep := 20;
    END_IF;

  20: (* Clamp *)
    ClampCmd := TRUE;
    IF ClampClosedSensor THEN
      ToolStep := 30;
    END_IF;

  30: (* Dock *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    IF DockInSensor THEN
      ToolStep := 40;
    END_IF;

  40: (* Open the door: the map sweeps while it opens *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF DoorOpenSensor THEN
      ToolStep := 50;
    END_IF;

  50: (* Wait for the sweep to finish, then say what is in the carrier *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF MapDone AND NOT MapCross AND WaferCount > 0 THEN
      ToolStep := 60;
    END_IF;

  60: (* Pick the first wafer out of the carrier *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := LoadPort;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      WaferHome := FALSE;
      ToolStep := 70;
    END_IF;

  70: (* Carry it to the aligner *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Aligner THEN
      ToolStep := 80;
    END_IF;

  80: (* Set it on the chuck: this is where the gripper lets go *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    VacuumCmd := FALSE;
    IF AlignerWaferPresent THEN
      ToolStep := 90;
    END_IF;

  90: (* Align it. The chuck owns the wafer; the arm does not move. *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    AlignerStart := TRUE;
    IF AlignerDone THEN
      ToolStep := 100;
    END_IF;

  100: (* Take it back, aligned *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      ToolStep := 110;
    END_IF;

  110: (* Open the slit valve — and wait for it before the arm moves *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF SlitValveOpenSensor THEN
      ToolStep := 120;
    END_IF;

  120: (* Into the chamber *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    VacuumCmd := TRUE;
    SlitValveCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Chamber THEN
      ToolStep := 130;
    END_IF;

  130: (* Let go: the chamber has it *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    VacuumCmd := FALSE;
    SlitValveCmd := TRUE;
    IF ChamberWaferPresent THEN
      ToolStep := 140;
    END_IF;

  140: (* Shut the gate: the chamber is sealed before anything is pumped *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    IF SlitValveClosedSensor THEN
      ToolStep := 150;
    END_IF;

  150: (* Pump down past the recipe pressure before any gas goes in *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    PumpCmd := TRUE;
    IF PressureMbar < 0.2 THEN
      ToolStep := 160;
    END_IF;

  160: (* Gas on, throttle pre-positioned: the loop inherits a small error *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := 60.0, TI := 2.0, TD := 0.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := TRUE, MAN_OUT := 60.0, REV := TRUE);
    ThrottleCmd := PressurePid.OUT;
    PrepositionTimer(IN := TRUE, PT := T#1500ms);
    IF PrepositionTimer.Q THEN
      ToolStep := 170;
    END_IF;

  170: (* Regulate, and only call it done when it has held the band *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    PumpCmd := TRUE;
    GasOn := TRUE;
    PressurePid(IN := PressureMbar, SETP := PressureSetpoint, KP := 60.0, TI := 2.0, TD := 0.0,
                OUT_MIN := 0.0, OUT_MAX := 100.0, MAN := FALSE, MAN_OUT := 60.0, REV := TRUE);
    ThrottleCmd := PressurePid.OUT;
    SettleTimer(IN := PressureMbar > PressureSetpoint - 0.02
                    AND PressureMbar < PressureSetpoint + 0.02,
                PT := T#2s);
    IF SettleTimer.Q THEN
      ProcessDone := TRUE;
      ToolStep := 180;
    END_IF;

  180: (* Open the gate to take the processed wafer out *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    PumpCmd := TRUE;
    SlitValveCmd := TRUE;
    IF SlitValveOpenSensor THEN
      ToolStep := 190;
    END_IF;

  190: (* Pick it up *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Chamber;
    PumpCmd := TRUE;
    SlitValveCmd := TRUE;
    VacuumCmd := TRUE;
    IF VacuumOk THEN
      ToolStep := 200;
    END_IF;

  200: (* Out of the chamber before the gate moves *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    PumpCmd := TRUE;
    SlitValveCmd := TRUE;
    VacuumCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = Aligner THEN
      ToolStep := 210;
    END_IF;

  210: (* Now the gate can shut *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := Aligner;
    PumpCmd := TRUE;
    VacuumCmd := TRUE;
    IF SlitValveClosedSensor THEN
      ToolStep := 220;
    END_IF;

  220: (* Back to the carrier *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := LoadPort;
    PumpCmd := TRUE;
    VacuumCmd := TRUE;
    IF RobotInPosition AND RobotAtStation = LoadPort THEN
      ToolStep := 230;
    END_IF;

  230: (* Put the wafer home: the last release of the run *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    RobotStationCmd := LoadPort;
    PumpCmd := TRUE;
    VacuumCmd := FALSE;
    IF NOT VacuumOk THEN
      WaferHome := TRUE;
      ToolStep := 240;
    END_IF;

  240: (* Close the door *)
    ClampCmd := TRUE;
    DockCmd := TRUE;
    RobotStationCmd := LoadPort;
    IF DoorClosedSensor THEN
      ToolStep := 250;
    END_IF;

  250: (* Undock *)
    ClampCmd := TRUE;
    RobotStationCmd := LoadPort;
    IF DockOutSensor THEN
      ToolStep := 260;
    END_IF;

  260: (* Unclamp *)
    RobotStationCmd := LoadPort;
    IF ClampOpenSensor THEN
      ToolStep := 270;
    END_IF;

  270: (* Send the carrier back to the OHT *)
    RobotStationCmd := LoadPort;
    U_REQ := TRUE;
    IF NOT CarrierPresent THEN
      ToolStep := 280;
    END_IF;

  280: (* Done. Another run needs the operator to ask for one. *)
    ToolDone := TRUE;
    IF NOT ToolStart THEN
      ToolDone := FALSE;
      ProcessDone := FALSE;
      WaferHome := FALSE;
      ToolStep := 0;
    END_IF;

  900: (* Faulted: every command is already dropped above, which is the safe
          state. The alarm stays latched until an operator acknowledges it —
          repairing the machine does not clear the alarm. *)
    ToolStep := 900;
    IF ResetBtn THEN
      ToolFault := FALSE;
      ToolStep := 0;
    END_IF;
END_CASE;

(* 8. The interlock that outranks the sequence: gas into a chamber with no
   working pump has nowhere to go. *)
IF NOT PumpReady THEN
  GasOn := FALSE;
END_IF;
`

export const lab8: Lab = {
  id: 'lab-8-bring-up',
  number: 8,
  title: 'Fault injection and full tool bring-up',
  briefing: BRIEFING,
  allowedTags: efemCell.tags.map((tag) => tag.name),
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  cases: [
    {
      id: 'full-route',
      title: 'One wafer, the whole route, no faults',
      teaches: 'Every module in the Cell, in one order, on one wafer, with one alarm that never fires.',
      foup: { slots: [2, 9], skewed: null },
      steps: [
        { kind: 'set', tag: 'ToolStart', value: true, note: 'the operator starts the tool' },
        {
          kind: 'check',
          label: 'the OHT delivers a carrier to the port',
          expect: { kind: 'becomes', tag: 'CarrierPresent', value: true, withinMs: 12000 },
        },
        {
          kind: 'check',
          label: 'the mapper counts the carrier correctly',
          expect: { kind: 'becomes', tag: 'WaferCount', value: 2, withinMs: 12000 },
        },
        {
          kind: 'check',
          label: 'a wafer reaches the chamber',
          expect: { kind: 'becomes', tag: 'ChamberWaferPresent', value: true, withinMs: 30000 },
        },
        {
          kind: 'check',
          label: 'the chamber holds the recipe pressure',
          expect: { kind: 'approaches', tag: 'PressureMbar', value: 0.3, tolerance: 0.02, withinMs: 30000 },
        },
        {
          kind: 'check',
          label: 'the processed wafer is back in its carrier',
          expect: { kind: 'becomes', tag: 'WaferHome', value: true, withinMs: 45000 },
        },
        {
          kind: 'check',
          label: 'the run finishes with the carrier back on the OHT',
          expect: { kind: 'becomes', tag: 'ToolDone', value: true, withinMs: 25000 },
        },
        { kind: 'check', label: 'with no fault', expect: { kind: 'equals', tag: 'ToolFault', value: false } },
      ],
    },
    {
      id: 'stuck-dock-sensor',
      title: 'A dock sensor that never closes',
      teaches:
        'The dock is home and the switch says otherwise. Only a deadline turns a stuck sensor into an alarm, and only an operator clears it.',
      foup: { slots: [2, 9], skewed: null },
      steps: [
        {
          kind: 'inject',
          fault: { kind: 'stuck-sensor', tag: 'DockInSensor', value: false },
          note: 'the dock-in switch sticks open',
        },
        { kind: 'set', tag: 'ToolStart', value: true },
        {
          kind: 'check',
          label: 'the watchdog raises the alarm',
          expect: { kind: 'becomes', tag: 'ToolFault', value: true, withinMs: 20000 },
        },
        {
          kind: 'check',
          label: 'the tool drops every command: the dock comes back out',
          expect: { kind: 'stays', tag: 'DockCmd', value: false, forMs: 1000 },
        },
        { kind: 'repair', tag: 'DockInSensor', note: 'the switch is replaced' },
        {
          kind: 'check',
          label: 'a repaired machine does not clear its own alarm',
          expect: { kind: 'stays', tag: 'ToolFault', value: true, forMs: 1000 },
        },
        { kind: 'set', tag: 'ResetBtn', value: true, note: 'the operator acknowledges' },
        {
          kind: 'check',
          label: 'acknowledging clears the alarm',
          expect: { kind: 'becomes', tag: 'ToolFault', value: false, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'and the tool finishes the wafer it was bringing up',
          expect: { kind: 'becomes', tag: 'ToolDone', value: true, withinMs: 60000 },
        },
      ],
    },
    {
      id: 'slow-slit-valve',
      title: 'A slit valve that is eight times slow',
      teaches:
        'A slow valve is not a broken one: without a deadline on the gate nothing can tell the two apart. The alarm is what makes eight times too slow a fault rather than a wait.',
      foup: { slots: [2, 9], skewed: null },
      steps: [
        {
          kind: 'inject',
          fault: { kind: 'slow-valve', tag: 'SlitValveCmd', factor: 8 },
          note: 'the slit valve actuator is starving for air',
        },
        { kind: 'set', tag: 'ToolStart', value: true },
        {
          kind: 'check',
          label: 'the gate watchdog raises the alarm',
          expect: { kind: 'becomes', tag: 'ToolFault', value: true, withinMs: 30000 },
        },
        {
          kind: 'check',
          label: 'the tool drops the gate command: the valve is told to shut',
          expect: { kind: 'stays', tag: 'SlitValveCmd', value: false, forMs: 1000 },
        },
        { kind: 'repair', tag: 'SlitValveCmd', note: 'the actuator is serviced' },
        {
          kind: 'check',
          label: 'a repaired machine does not clear its own alarm',
          expect: { kind: 'stays', tag: 'ToolFault', value: true, forMs: 500 },
        },
        { kind: 'set', tag: 'ResetBtn', value: true, note: 'the operator acknowledges' },
        {
          kind: 'check',
          label: 'acknowledging clears the alarm',
          expect: { kind: 'becomes', tag: 'ToolFault', value: false, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'the wafer on the blade still goes in, through the process, and home again',
          expect: { kind: 'becomes', tag: 'ToolDone', value: true, withinMs: 60000 },
        },
        {
          kind: 'check',
          label: 'the wafer is back in its carrier',
          expect: { kind: 'equals', tag: 'WaferHome', value: true },
        },
      ],
    },
    {
      id: 'vacuum-leak',
      title: 'A chamber that will not pump down',
      teaches:
        'A leak is not a leak to a sequence: it is a pumpdown that did not finish. The gas never opens, the alarm latches, and the recipe only runs once the machine is actually fixed.',
      foup: { slots: [2, 9], skewed: null },
      steps: [
        {
          kind: 'inject',
          fault: { kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 650 },
          note: 'a seal is leaking 650 sccm into the chamber',
        },
        { kind: 'set', tag: 'ToolStart', value: true },
        {
          kind: 'check',
          label: 'the pumpdown watchdog raises the alarm',
          expect: { kind: 'becomes', tag: 'ToolFault', value: true, withinMs: 45000 },
        },
        {
          kind: 'check',
          label: 'the safe state: the pump is stopped',
          expect: { kind: 'stays', tag: 'PumpCmd', value: false, forMs: 1000 },
        },
        {
          kind: 'check',
          label: 'the safe state: no gas was ever admitted',
          expect: { kind: 'stays', tag: 'GasOn', value: false, forMs: 1000 },
        },
        { kind: 'repair', tag: 'PressureRaw', note: 'the seal is replaced' },
        {
          kind: 'check',
          label: 'a repaired machine does not clear its own alarm',
          expect: { kind: 'stays', tag: 'ToolFault', value: true, forMs: 500 },
        },
        { kind: 'set', tag: 'ResetBtn', value: true, note: 'the operator acknowledges' },
        {
          kind: 'check',
          label: 'the wafer that was already in the chamber gets its process',
          expect: { kind: 'becomes', tag: 'ProcessDone', value: true, withinMs: 30000 },
        },
        {
          kind: 'check',
          label: 'and the run finishes',
          expect: { kind: 'becomes', tag: 'ToolDone', value: true, withinMs: 60000 },
        },
        { kind: 'check', label: 'with the alarm cleared', expect: { kind: 'equals', tag: 'ToolFault', value: false } },
      ],
    },
    {
      id: 'gas-needs-a-running-pump',
      title: 'Across the whole route, gas never flows into a dead pump',
      teaches:
        'An interlock is a condition, not an ordering — and a whole-tool run is where an ordering gets its chance to be wrong.',
      foup: { slots: [2, 9], skewed: null },
      steps: [
        { kind: 'set', tag: 'ToolStart', value: true },
        {
          kind: 'check',
          label: 'the gas valve is never open while the pump is not ready',
          expect: { kind: 'neverWhile', tag: 'GasOn', value: true, whileTag: 'PumpReady', whileValue: false, forMs: 32000 },
        },
        {
          kind: 'check',
          label: 'and the run completes',
          expect: { kind: 'becomes', tag: 'ToolDone', value: true, withinMs: 32000 },
        },
      ],
    },
  ],
}
