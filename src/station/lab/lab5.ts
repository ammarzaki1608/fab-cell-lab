import { efemCell } from '../cells/efem'
import type { FoupContent } from '../cells/foup'
import type { Lab } from './types'

/**
 * Lab 5: the SEMI E10 state machine and the host interface.
 *
 * Everything up to here has been about one mechanism at a time. This Lab is about
 * the question a fab actually asks of a tool: is it making wafers, and if not,
 * why not? That answer has a standard shape — six E10 states — and a standard
 * consumer: the MES, which computes availability from the time the tool reports.
 *
 * Two lessons do the teaching:
 *
 * - The state must be set in exactly one place. A tool that is Productive in the
 *   state machine and in fault somewhere else reports 100 % availability while it
 *   is broken, and the number is what the fab manages on.
 * - A recipe is a preset of setpoints, and a download is not a live edit. Changing
 *   ProcessTime while a lot is running changes the lot.
 */

/** The full 25-wafer carrier, minus the wafers a sparse Case leaves out. */
const full = (): FoupContent => ({ slots: Array.from({ length: 25 }, (_, index) => index + 1), skewed: null })

/** The load sequence from Lab 3 and the mapping from Lab 4, so both are settled. */
const LOAD_AND_MAP = `(* The load port sequence, carried over from Lab 3. *)
ClampCmd := FALSE;
DockCmd := FALSE;
DoorOpenCmd := FALSE;

IF ES THEN
  SequenceStep := 0;
END_IF;

CASE SequenceStep OF
  0:
    IF CarrierPresent AND LoadStart AND NOT ES THEN
      SequenceStep := 10;
    ELSIF CarrierPresent AND UnloadStart AND NOT ES THEN
      SequenceStep := 60;
    END_IF;

  10:
    ClampCmd := TRUE;
    IF ClampClosedSensor THEN
      SequenceStep := 20;
    END_IF;

  20:
    ClampCmd := TRUE;
    DockCmd := TRUE;
    IF DockInSensor THEN
      SequenceStep := 30;
    END_IF;

  30:
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF DoorOpenSensor THEN
      SequenceStep := 40;
    END_IF;

  40:
    ClampCmd := TRUE;
    DockCmd := TRUE;
    DoorOpenCmd := TRUE;
    IF UnloadStart THEN
      SequenceStep := 60;
    END_IF;

  60:
    ClampCmd := TRUE;
    DockCmd := TRUE;
    IF DoorClosedSensor THEN
      SequenceStep := 70;
    END_IF;

  70:
    ClampCmd := TRUE;
    IF DockOutSensor THEN
      SequenceStep := 80;
    END_IF;

  80:
    IF ClampOpenSensor THEN
      SequenceStep := 0;
    END_IF;
END_CASE;

(* The mapping from Lab 4: the sensor forgets, so the SlotMap remembers. *)
IF MapSlot = 1 THEN
  FOR MapIndex := 1 TO 25 DO
    SlotMap[MapIndex] := FALSE;
  END_FOR;
  WaferCount := 0;
  MapCross := FALSE;
  MapDone := FALSE;
END_IF;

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

CarrierReady := MapDone AND NOT MapCross AND NOT SequenceFault;
`

const STARTING = `(* Lab 5 — the E10 state and the host interface.

   The MES Panel on the right writes HostStartLot, HostRecipe and HostMode, and
   reads E10State. The two must agree: the panel shows the state this Program
   reports, so a wrong state is a wrong number in a report somebody is managed on.

   Where it stands: the load sequence and the map work, and the panel's START LOT
   button gets an answer. *)
${LOAD_AND_MAP}
IF HostStartLot THEN
  E10State := Productive;
  LotActive := TRUE;
END_IF;

IF HostStopLot THEN
  E10State := Standby;
  LotActive := FALSE;
END_IF;

IF ES THEN
  E10State := Standby;
  LotActive := FALSE;
END_IF;

(* "The recipe is whatever the host last sent." *)
RecipeLoaded := HostRecipe;
IF HostRecipe = 1 THEN
  ProcessTime := T#2s;
ELSIF HostRecipe = 2 THEN
  ProcessTime := T#4s;
ELSIF HostRecipe = 3 THEN
  ProcessTime := T#6s;
END_IF;
`

const REFERENCE = `(* Lab 5 reference — six states, one Tag, one place that sets it.

   The rule that makes this the reference and not just a working Program: E10State
   is written in exactly one statement per state, inside one CASE. Every input that
   could change the state is turned into a condition, never into a second writer. *)
VAR
  LotTimer : TON;
  StartTrigger : R_TRIG;
END_VAR

${LOAD_AND_MAP}
(* --- A fault outranks every state. A faulted tool cannot be Productive. --- *)
Faulted := ES OR SequenceFault;
IF Faulted THEN
  E10State := UnscheduledDowntime;
  LotActive := FALSE;
END_IF;

(* --- The recipe: named setpoints, downloaded once, not edited live. ---
   A recipe change is a download. Only a tool that is not running a lot may
   download, so Productive is the one state that refuses. *)
IF HostRecipe >= 1 AND HostRecipe <= 3 AND E10State <> Productive THEN
  RecipeLoaded := HostRecipe;
END_IF;

CASE RecipeLoaded OF
  1:
    ProcessTime := T#2s;
    WaferTarget := 25;
  2:
    ProcessTime := T#4s;
    WaferTarget := 13;
  3:
    ProcessTime := T#6s;
    WaferTarget := 25;
END_CASE;

(* --- The lot timer. The chamber is ticket 12; this is its stopwatch. --- *)
LotTimer(IN := E10State = Productive, PT := ProcessTime);

(* --- A host command is an edge, not a level. ---
   START LOT stays on until the host turns it off. Starting a lot on the level
   would start another lot the instant the first one finished. *)
StartTrigger(CLK := HostStartLot);

(* --- What "can start a lot" means, kept in a Tag so the panel can show it. --- *)
StartPermissive := HostCarrierIn
  AND CarrierReady
  AND WaferCount >= WaferTarget
  AND NOT Faulted;

(* --- The machine itself. One writer. --- *)
CASE E10State OF
  NonScheduled:
    LotActive := FALSE;
    IF HostScheduled THEN
      E10State := Standby;
    END_IF;

  UnscheduledDowntime:
    LotActive := FALSE;
    IF NOT Faulted AND ResetBtn THEN
      E10State := Standby;
    END_IF;

  ScheduledDowntime:
    LotActive := FALSE;
    IF HostMode = ProductionMode AND NOT Faulted THEN
      E10State := Standby;
    END_IF;

  Engineering:
    LotActive := FALSE;
    IF HostMode <> EngineeringMode AND NOT Faulted THEN
      E10State := Standby;
    END_IF;

  Standby:
    LotActive := FALSE;
    IF NOT HostScheduled THEN
      E10State := NonScheduled;
    ELSIF HostMode = MaintenanceMode THEN
      E10State := ScheduledDowntime;
    ELSIF HostMode = EngineeringMode THEN
      E10State := Engineering;
    ELSIF StartTrigger.Q AND StartPermissive THEN
      (* The state and the lot change together. A Scan of Productive with no lot
         active is a Scan of availability that never existed. *)
      E10State := Productive;
      LotActive := TRUE;
    END_IF;

  Productive:
    LotActive := TRUE;
    IF HostStopLot THEN
      LotActive := FALSE;
      E10State := Standby;
    ELSIF LotTimer.Q THEN
      LotsDone := LotsDone + 1;
      LotActive := FALSE;
      E10State := Standby;
    END_IF;
ELSE
  (* An E10State the Program does not recognise is a fault, not a guess. *)
  E10State := UnscheduledDowntime;
  LotActive := FALSE;
END_CASE;
`

/** The commands every Lab 5 Case sends to get a mapped carrier under the robot. */
const loadAndMap = (): readonly import('./types').LabStep[] => [
  { kind: 'set', tag: 'CarrierPresent', value: true, note: 'the OHT puts a carrier on the port' },
  { kind: 'set', tag: 'LoadStart', value: true },
  {
    kind: 'check',
    label: 'the carrier is mapped',
    expect: { kind: 'becomes', tag: 'CarrierReady', value: true, withinMs: 9000 },
  },
]

/** Turn the host's START LOT on and off: a command is an edge, and the host holds it. */
const startLot = (): readonly import('./types').LabStep[] => [
  { kind: 'set', tag: 'HostCarrierIn', value: true, note: 'the host says this carrier is expected' },
  { kind: 'set', tag: 'HostStartLot', value: true },
]

export const lab5: Lab = {
  id: 'lab-5-e10-state',
  number: 5,
  title: 'E10 state and the host interface',
  briefing: [
    'A tool that is not making wafers is either about to, or it is not, and the difference is where the money goes. SEMI E10 gives that difference six names: Non-Scheduled Time, Unscheduled Downtime, Scheduled Downtime, Engineering Time, Standby Time and Productive Time. They add up to all of the time there is, so a tool reports exactly one of them at every moment, and the MES computes availability from the totals.',
    'So E10State is one Tag — an enumerated INT whose members are those six names — and this Lab is the machine that keeps it true. The MES Panel on the right is the host: it writes requests (carrier in, start lot, stop lot, recipe, mode) and reads E10State. It cannot reach the Cell, the mechanisms or any other Tag. That is the real interface of a 300 mm tool, and it is why a state the PLC reports is a number somebody is managed on.',
    'The rule that matters more than any transition: E10State is written in exactly one place. A Program that sets Productive in the machine and Standby in the fault handler has two truths, and the last one to run wins — so the tool reads as Productive while it is faulted, and the availability report is a lie that no amount of downstream arithmetic can fix.',
    'A recipe is a preset, not an edit. Selecting one downloads its setpoints (ProcessTime, WaferTarget) into the Tags the Program uses; it cannot be downloaded while a lot is running, because changing the setpoint halfway through would change the lot. The presets here are seconds, not minutes, so you can watch three of them in a coffee break.',
    'A host command is an edge. START LOT is a bit the host turns on and leaves on; if the machine starts a lot whenever that bit is true, it starts another lot the moment the first one finishes. Latch the rising edge, and let the host decide when it wants the next lot.',
    'And the last trap is accounting itself: Maintenance mode is Scheduled Downtime, not Standby. Folding every non-productive minute into Standby inflates availability to the point where the number stops meaning anything — which is exactly the mistake this Lab exists to make visible.',
  ],
  allowedTags: [
    'CarrierPresent',
    'LoadStart',
    'UnloadStart',
    'ES',
    'ClampCmd',
    'ClampClosedSensor',
    'ClampOpenSensor',
    'DockCmd',
    'DockInSensor',
    'DockOutSensor',
    'DoorOpenCmd',
    'DoorOpenSensor',
    'DoorClosedSensor',
    'SequenceStep',
    'SequenceFault',
    'MapSlot',
    'MapWafer',
    'MapSkewed',
    'MapSweepDone',
    'SlotMap',
    'MapIndex',
    'WaferCount',
    'MapDone',
    'MapCross',
    'CarrierReady',
    'HostScheduled',
    'HostCarrierIn',
    'HostStartLot',
    'HostStopLot',
    'HostRecipe',
    'HostMode',
    'ResetBtn',
    'E10State',
    'RecipeLoaded',
    'ProcessTime',
    'WaferTarget',
    'LotActive',
    'LotsDone',
    'Faulted',
    'StartPermissive',
  ],
  mes: true,
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  cases: [
    {
      id: 'comes-up-in-standby',
      title: 'A scheduled tool comes up in Standby',
      teaches: 'Standy is a state you report, not a state you happen to be in. A tool that never sets E10State reports Non-Scheduled Time forever.',
      steps: [
        {
          kind: 'check',
          label: 'the tool says Standby',
          expect: { kind: 'becomes', tag: 'E10State', value: 4, withinMs: 1000 },
        },
        {
          kind: 'check',
          label: 'and stays there',
          expect: { kind: 'stays', tag: 'E10State', value: 4, forMs: 500 },
        },
        {
          kind: 'check',
          label: 'with no lot running',
          expect: { kind: 'equals', tag: 'LotActive', value: false },
        },
      ],
    },
    {
      id: 'start-lot-goes-productive',
      title: 'START LOT on a ready carrier makes the tool Productive',
      teaches: 'Productive is earned: a lot, a mapped carrier and a host that asked for it. Any one missing and the tool is still Standby.',
      foup: full(),
      steps: [
        ...loadAndMap(),
        ...startLot(),
        {
          kind: 'check',
          label: 'the tool goes Productive',
          expect: { kind: 'becomes', tag: 'E10State', value: 5, withinMs: 1000 },
        },
        {
          kind: 'check',
          label: 'and says a lot is active',
          expect: { kind: 'equals', tag: 'LotActive', value: true },
        },
        {
          kind: 'check',
          label: 'the panel is told the tool can start',
          expect: { kind: 'equals', tag: 'StartPermissive', value: true },
        },
      ],
    },
    {
      id: 'lot-completes-back-to-standby',
      title: 'The lot finishes on its own and the tool returns to Standby',
      teaches: 'The recipe decides how long Productive lasts. One lot means one increment of LotsDone, not one per Scan of the timer.',
      foup: full(),
      steps: [
        ...loadAndMap(),
        ...startLot(),
        {
          kind: 'check',
          label: 'the tool is Productive',
          expect: { kind: 'becomes', tag: 'E10State', value: 5, withinMs: 1000 },
        },
        {
          kind: 'check',
          label: 'the lot runs its 2 s recipe',
          expect: { kind: 'stays', tag: 'E10State', value: 5, forMs: 1500 },
        },
        {
          kind: 'check',
          label: 'then returns to Standby',
          expect: { kind: 'becomes', tag: 'E10State', value: 4, withinMs: 4000 },
        },
        {
          kind: 'check',
          label: 'having finished exactly one lot',
          expect: { kind: 'equals', tag: 'LotsDone', value: 1 },
        },
        {
          kind: 'check',
          label: 'and no lot is active',
          expect: { kind: 'equals', tag: 'LotActive', value: false },
        },
        {
          kind: 'check',
          label: 'a lot never counts twice',
          expect: { kind: 'stays', tag: 'LotsDone', value: 1, forMs: 500 },
        },
        {
          // The host does not turn START LOT off. A machine that starts on the
          // level begins another lot the moment this one ends, and the tool runs
          // lot after lot that nobody scheduled.
          kind: 'check',
          label: 'and the host’s command still being on does not start a second lot',
          expect: { kind: 'stays', tag: 'E10State', value: 4, forMs: 2500 },
        },
      ],
    },
    {
      id: 'fault-is-unscheduled-downtime',
      title: 'An emergency stop during a lot is Unscheduled Downtime',
      teaches: 'A fault the tool could not plan for is Unscheduled Downtime, and a faulted tool is never Productive — whatever the rest of the Program believes.',
      foup: full(),
      steps: [
        ...loadAndMap(),
        ...startLot(),
        {
          kind: 'check',
          label: 'the tool is Productive',
          expect: { kind: 'becomes', tag: 'E10State', value: 5, withinMs: 1000 },
        },
        { kind: 'set', tag: 'ES', value: true, note: 'somebody hits the E-stop' },
        {
          kind: 'check',
          label: 'the tool reports Unscheduled Downtime',
          expect: { kind: 'becomes', tag: 'E10State', value: 1, withinMs: 500 },
        },
        {
          kind: 'check',
          label: 'no lot is left active',
          expect: { kind: 'equals', tag: 'LotActive', value: false },
        },
        {
          kind: 'check',
          label: 'and it stays down for the whole fault',
          expect: { kind: 'stays', tag: 'E10State', value: 1, forMs: 500 },
        },
        {
          kind: 'check',
          label: 'a faulted tool is never Productive',
          expect: {
            kind: 'neverWhile',
            tag: 'E10State',
            value: 5,
            whileTag: 'ES',
            whileValue: true,
            forMs: 500,
          },
        },
        { kind: 'set', tag: 'ES', value: false, note: 'the E-stop is released' },
        {
          kind: 'check',
          label: 'the tool waits for the operator',
          expect: { kind: 'stays', tag: 'E10State', value: 1, forMs: 500 },
        },
        { kind: 'set', tag: 'ResetBtn', value: true, note: 'and presses reset' },
        {
          kind: 'check',
          label: 'then returns to Standby',
          expect: { kind: 'becomes', tag: 'E10State', value: 4, withinMs: 500 },
        },
      ],
    },
    {
      id: 'recipe-writes-its-presets',
      title: 'Selecting a recipe downloads its setpoints',
      teaches: 'A recipe is data: the Program must translate the selection into the setpoints the machine uses, and report which one is loaded.',
      steps: [
        { kind: 'advance', ms: 50, note: 'a few Scans, so the Program has run' },
        {
          kind: 'check',
          label: 'recipe 1 is loaded at boot',
          expect: { kind: 'equals', tag: 'RecipeLoaded', value: 1 },
        },
        {
          kind: 'check',
          label: 'with its 2 s process time',
          expect: { kind: 'equals', tag: 'ProcessTime', value: 2000 },
        },
        { kind: 'set', tag: 'HostRecipe', value: 3, note: 'the host selects recipe 3' },
        {
          kind: 'check',
          label: 'the download is reported',
          expect: { kind: 'becomes', tag: 'RecipeLoaded', value: 3, withinMs: 200 },
        },
        {
          kind: 'check',
          label: 'and 6 s is now the process time',
          expect: { kind: 'equals', tag: 'ProcessTime', value: 6000 },
        },
        {
          kind: 'check',
          label: 'with 25 wafers expected',
          expect: { kind: 'equals', tag: 'WaferTarget', value: 25 },
        },
        { kind: 'set', tag: 'HostRecipe', value: 2 },
        {
          kind: 'check',
          label: 'a second download replaces the first',
          expect: { kind: 'becomes', tag: 'RecipeLoaded', value: 2, withinMs: 200 },
        },
        {
          kind: 'check',
          label: 'and 4 s, not 6',
          expect: { kind: 'equals', tag: 'ProcessTime', value: 4000 },
        },
      ],
    },
    {
      id: 'recipe-is-frozen-during-a-lot',
      title: 'A recipe cannot be downloaded while a lot is running',
      teaches: 'Editing setpoints mid-lot changes the lot. The download waits, and the running lot keeps the recipe it started with.',
      foup: full(),
      steps: [
        ...loadAndMap(),
        ...startLot(),
        {
          kind: 'check',
          label: 'the tool is Productive',
          expect: { kind: 'becomes', tag: 'E10State', value: 5, withinMs: 1000 },
        },
        { kind: 'set', tag: 'HostRecipe', value: 3, note: 'the host asks for a different recipe' },
        {
          kind: 'check',
          label: 'the setpoint does not change under the lot',
          expect: { kind: 'equals', tag: 'ProcessTime', value: 2000 },
        },
        {
          kind: 'check',
          label: 'and nothing claims a new recipe is loaded',
          expect: {
            kind: 'neverWhile',
            tag: 'RecipeLoaded',
            value: 3,
            whileTag: 'E10State',
            whileValue: 5,
            forMs: 1500,
          },
        },
        {
          kind: 'check',
          label: 'the lot still finishes on its own recipe',
          expect: { kind: 'becomes', tag: 'LotsDone', value: 1, withinMs: 4000 },
        },
      ],
    },
    {
      id: 'maintenance-is-scheduled-downtime',
      title: 'Maintenance mode is Scheduled Downtime, not Standby',
      teaches: 'Every non-productive minute has a name. Planned work is Scheduled Downtime; counting it as Standby inflates availability.',
      steps: [
        { kind: 'set', tag: 'HostMode', value: 2, note: 'the host schedules maintenance' },
        {
          kind: 'check',
          label: 'the tool reports Scheduled Downtime',
          expect: { kind: 'becomes', tag: 'E10State', value: 2, withinMs: 200 },
        },
        {
          kind: 'check',
          label: 'a tool in maintenance is never Productive',
          expect: {
            kind: 'neverWhile',
            tag: 'E10State',
            value: 5,
            whileTag: 'HostMode',
            whileValue: 2,
            forMs: 500,
          },
        },
        { kind: 'set', tag: 'HostStartLot', value: true, note: 'the host tries to start a lot anyway' },
        {
          kind: 'check',
          label: 'and the attempt changes nothing',
          expect: { kind: 'stays', tag: 'E10State', value: 2, forMs: 500 },
        },
        { kind: 'set', tag: 'HostMode', value: 0, note: 'maintenance is finished' },
        {
          kind: 'check',
          label: 'the tool returns to Standby',
          expect: { kind: 'becomes', tag: 'E10State', value: 4, withinMs: 500 },
        },
      ],
    },
    {
      id: 'wrong-carrier-is-refused',
      title: 'A lot will not start on a carrier the host did not ask for',
      teaches: 'The permissive is a set of conditions, and a Program that only checks the button will process a carrier nobody claimed.',
      foup: full(),
      steps: [
        ...loadAndMap(),
        { kind: 'set', tag: 'HostStartLot', value: true, note: 'START LOT, but no carrier-in from the host' },
        {
          kind: 'check',
          label: 'the tool stays in Standby',
          expect: { kind: 'stays', tag: 'E10State', value: 4, forMs: 1000 },
        },
        {
          kind: 'check',
          label: 'and reports why',
          expect: { kind: 'equals', tag: 'StartPermissive', value: false },
        },
        { kind: 'check', label: 'nothing is processed', expect: { kind: 'equals', tag: 'LotsDone', value: 0 } },
      ],
    },
  ],
}
