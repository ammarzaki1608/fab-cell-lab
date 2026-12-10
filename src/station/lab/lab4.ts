import { efemCell } from '../cells/efem'
import type { FoupContent } from '../cells/foup'
import type { Lab } from './types'

/**
 * Lab 4: FOUP mapping.
 *
 * The load port can now seal a carrier and open it. What nobody knows yet is what
 * is inside it: 25 wafers, none, four, or one lying across two slots. A real tool
 * finds out with a mapping sensor that rides the door, reads one slot at a time
 * as the door opens, and forgets everything it has already passed.
 *
 * The whole Lab is that asymmetry: the sensor has no memory, so the PLC must.
 */

/** A 25-element map for the Cases, written the way the sensor would fill it. */
const mapOf = (slots: readonly number[]): readonly boolean[] =>
  Array.from({ length: 25 }, (_, index) => slots.includes(index + 1))

const FULL = mapOf(Array.from({ length: 25 }, (_, index) => index + 1))
const SPARSE = mapOf([1, 7, 13, 25])
const EMPTY = mapOf([])
const CROSS = mapOf(Array.from({ length: 25 }, (_, index) => index + 1))

const FULL_FOUP_CASE: FoupContent = { slots: Array.from({ length: 25 }, (_, index) => index + 1), skewed: null }
const SPARSE_FOUP_CASE: FoupContent = { slots: [1, 7, 13, 25], skewed: null }
const EMPTY_FOUP_CASE: FoupContent = { slots: [], skewed: null }
/** 24 wafers: 1–12, one wafer across 13 and 14, then 15–25. */
const CROSS_FOUP_CASE: FoupContent = {
  slots: [...Array.from({ length: 14 }, (_, index) => index + 1), ...Array.from({ length: 11 }, (_, index) => index + 15)],
  skewed: 13,
}

/** The load sequence from Lab 3, so this Lab is about mapping and nothing else. */
const LOAD_SEQUENCE = `(* The load port sequence, carried over from Lab 3. *)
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
`

const STARTING = `(* Lab 4 — wafer mapping.
   The sequence is done: clamp, dock, open. Now find out what is inside.

   "The sensor tells me what is in the carrier, so read it while the door opens." *)
${LOAD_SEQUENCE}
IF MapWafer THEN
  SlotMap[MapSlot] := TRUE;
  WaferCount := WaferCount + 1;
END_IF;

MapDone := MapSweepDone;
CarrierReady := MapDone;
`

const REFERENCE = `(* Lab 4 reference — map the carrier, and say what you found.

   The mapping sensor reports one slot and forgets it. So this Program is the
   memory: it clears the map when a sweep starts and records every reading as the
   door passes. A map that is only ever added to is a map of every carrier the
   port has ever seen. *)
${LOAD_SEQUENCE}
(* A sweep starts at slot 1. Clearing here is what makes the second carrier's map
   the second carrier's, and not the sum of both. *)
IF MapSlot = 1 THEN
  FOR MapIndex := 1 TO 25 DO
    SlotMap[MapIndex] := FALSE;
  END_FOR;
  WaferCount := 0;
  MapCross := FALSE;
  MapDone := FALSE;
END_IF;

(* Record what the sensor sees where it is now. Two details make the count right:

   - The sensor sits on a slot for three Scans, not one. Counting on the level
     would count each wafer three times, so the map itself is the memory: a slot
     is recorded, and counted, only the first Scan it reads as occupied.
   - A cross-slotted wafer reads as material in two slots but is one wafer. It is
     flagged where it starts, and counted once, by the reading that is not
     flagged. *)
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

(* A carrier the robot may touch is one that is mapped and not cross-slotted.
   An empty carrier is a perfectly good carrier: 0 wafers is an answer. *)
CarrierReady := MapDone AND NOT MapCross AND NOT SequenceFault;
`

export const lab4: Lab = {
  id: 'lab-4-foup-mapping',
  number: 4,
  title: 'FOUP mapping',
  briefing: [
    'A carrier is a sealed plastic box. Once it is docked and open, the tool still does not know what is inside it: 25 wafers, or four, or none, or one sitting across two slots where it will be dropped by the first robot that tries to pick it up.',
    'The mapping sensor answers that. It sits on the port door and sweeps the 25 slots as the door opens, reporting one slot at a time: which slot it is on, whether there is a wafer there, and whether that wafer is lying across two slots. By the time the door is fully open it has seen everything and remembers none of it.',
    'So the map is yours to keep. SlotMap is an ARRAY[1..25] OF BOOL and it is the memory of this Lab: a FOR loop clears it, and every reading the sensor gives fills one element. The sensor is the eyes; the array is the notepad; the PLC is what stands between them.',
    'Clear the map when a sweep starts, not when it ends. A map that is only ever written to is not a map of this carrier — it is a map of every carrier the port has ever seen, and the second carrier will inherit the first carrier’s wafers. The Case that fails a Program for this is the one that runs the port twice.',
    'Two readings are not whole wafers. A cross-slotted wafer reads as material in two adjacent slots but is one wafer, so it is flagged where it starts: count it once, and raise MapCross. A cross-slotted carrier must not be reported ready to the robot — the first pick would drop a wafer into the tool.',
    'And an empty carrier is a valid answer. Zero wafers, a complete map, and a carrier the robot may take: that is a good load. A Program that only says MapDone when it counted something cannot tell an empty carrier from a broken sensor, and that is the failure this Lab is really about.',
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
  ],
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  cases: [
    {
      id: 'full-foup-maps',
      title: 'A full carrier maps 25 wafers',
      teaches: 'The sweep and the map have to agree; the count is a property of the carrier, not of the number of Scans you watched it for.',
      foup: FULL_FOUP_CASE,
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true, note: 'a full carrier on the shelf' },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the sweep finishes',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 8000 },
        },
        { kind: 'check', label: 'the map is complete', expect: { kind: 'equals', tag: 'MapDone', value: true } },
        { kind: 'check', label: 'every slot holds a wafer', expect: { kind: 'equals', tag: 'SlotMap', value: FULL } },
        {
          kind: 'check',
          label: 'and there are 25 of them',
          expect: { kind: 'equals', tag: 'WaferCount', value: 25 },
        },
        {
          kind: 'check',
          label: 'nothing is cross-slotted',
          expect: { kind: 'equals', tag: 'MapCross', value: false },
        },
        {
          kind: 'check',
          label: 'the robot may take it',
          expect: { kind: 'equals', tag: 'CarrierReady', value: true },
        },
      ],
    },
    {
      id: 'sparse-foup-maps-exactly',
      title: 'A carrier with four wafers maps four slots, not four somewhere near',
      teaches: 'Slot numbers are the map: an off-by-one maps a wafer the robot will not find, and an empty slot the robot will crash into.',
      foup: SPARSE_FOUP_CASE,
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the sweep finishes',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 8000 },
        },
        { kind: 'check', label: 'the map is complete', expect: { kind: 'equals', tag: 'MapDone', value: true } },
        { kind: 'check', label: 'the whole map', expect: { kind: 'equals', tag: 'SlotMap', value: SPARSE } },
        { kind: 'check', label: 'slot 1 is occupied', expect: { kind: 'equals', tag: 'SlotMap', index: 1, value: true } },
        { kind: 'check', label: 'slot 7 is occupied', expect: { kind: 'equals', tag: 'SlotMap', index: 7, value: true } },
        {
          kind: 'check',
          label: 'slot 13 is occupied',
          expect: { kind: 'equals', tag: 'SlotMap', index: 13, value: true },
        },
        {
          kind: 'check',
          label: 'slot 25 is occupied',
          expect: { kind: 'equals', tag: 'SlotMap', index: 25, value: true },
        },
        {
          kind: 'check',
          label: 'slot 6 is empty',
          expect: { kind: 'equals', tag: 'SlotMap', index: 6, value: false },
        },
        {
          kind: 'check',
          label: 'four wafers, not four slots passed',
          expect: { kind: 'equals', tag: 'WaferCount', value: 4 },
        },
        {
          kind: 'check',
          label: 'the robot may take it',
          expect: { kind: 'equals', tag: 'CarrierReady', value: true },
        },
      ],
    },
    {
      id: 'empty-foup-is-an-answer',
      title: 'An empty carrier is a complete map of nothing',
      teaches: 'Zero wafers and a finished map is a good load. Only a Program that reports done on an empty sweep can tell an empty carrier from a broken sensor.',
      foup: EMPTY_FOUP_CASE,
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the sweep still finishes',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 8000 },
        },
        { kind: 'check', label: 'the map is complete', expect: { kind: 'equals', tag: 'MapDone', value: true } },
        { kind: 'check', label: 'and empty', expect: { kind: 'equals', tag: 'SlotMap', value: EMPTY } },
        { kind: 'check', label: 'no wafers found', expect: { kind: 'equals', tag: 'WaferCount', value: 0 } },
        {
          kind: 'check',
          label: 'the empty carrier is still the robot’s to take',
          expect: { kind: 'equals', tag: 'CarrierReady', value: true },
        },
      ],
    },
    {
      id: 'cross-slotted-is-flagged',
      title: 'A cross-slotted wafer is counted once and the carrier is not offered',
      teaches: 'Two readings, one wafer: a Program that counts readings miscounts the carrier, and one that ignores the flag hands the robot a wafer it will drop.',
      foup: CROSS_FOUP_CASE,
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the sweep finishes',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 8000 },
        },
        { kind: 'check', label: 'the map is complete', expect: { kind: 'equals', tag: 'MapDone', value: true } },
        {
          kind: 'check',
          label: 'both slots read as material',
          expect: { kind: 'equals', tag: 'SlotMap', value: CROSS },
        },
        {
          kind: 'check',
          label: 'the cross-slot is flagged',
          expect: { kind: 'equals', tag: 'MapCross', value: true },
        },
        {
          kind: 'check',
          label: '24 wafers, not 25 readings',
          expect: { kind: 'equals', tag: 'WaferCount', value: 24 },
        },
        {
          kind: 'check',
          label: 'and the robot is not offered it',
          expect: { kind: 'equals', tag: 'CarrierReady', value: false },
        },
      ],
    },
    {
      id: 'remapping-does-not-double-count',
      title: 'A new carrier gets a new map, not the old one plus more',
      teaches: 'Clear at the start of a sweep, not the end: a map that is only ever added to is a map of every carrier the port has seen.',
      foup: SPARSE_FOUP_CASE,
      steps: [
        { kind: 'set', tag: 'CarrierPresent', value: true },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the first carrier maps',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 8000 },
        },
        {
          kind: 'check',
          label: 'four wafers the first time',
          expect: { kind: 'equals', tag: 'WaferCount', value: 4 },
        },
        { kind: 'set', tag: 'LoadStart', value: false },
        { kind: 'set', tag: 'UnloadStart', value: true, note: 'the OHT takes it away' },
        {
          kind: 'check',
          label: 'the carrier goes back out',
          expect: { kind: 'becomes', tag: 'ClampOpenSensor', value: true, withinMs: 8000 },
        },
        { kind: 'set', tag: 'UnloadStart', value: false },
        {
          kind: 'check',
          label: 'the port is idle again',
          expect: { kind: 'equals', tag: 'SequenceStep', value: 0 },
        },
        {
          kind: 'foup',
          content: { slots: [2, 9], skewed: null },
          note: 'a different carrier arrives: a wafer in slot 2 and one in slot 9',
        },
        { kind: 'set', tag: 'LoadStart', value: true },
        {
          kind: 'check',
          label: 'the second sweep finishes',
          expect: { kind: 'becomes', tag: 'MapSweepDone', value: true, withinMs: 12000 },
        },
        {
          kind: 'check',
          label: 'two wafers, not four plus two',
          expect: { kind: 'equals', tag: 'WaferCount', value: 2 },
        },
        {
          kind: 'check',
          label: 'slots 2 and 9 only',
          expect: { kind: 'equals', tag: 'SlotMap', value: mapOf([2, 9]) },
        },
        {
          kind: 'check',
          label: 'and the old carrier is gone from the map',
          expect: { kind: 'equals', tag: 'SlotMap', index: 7, value: false },
        },
      ],
    },
  ],
}
