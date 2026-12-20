import { efemCell } from '../cells/efem'
import type { LadderDocument } from '../ladder/types'
import type { Lab } from './types'

const STARTING = `// Lab 1 — EFEM door interlock
// The door opens while OPEN is pressed. Make it obey the two EFEM permissives.
DoorOpenCmd := OpenBtn;
`

const REFERENCE = `// Lab 1 reference — the request is the button AND the permissives.
// Notice what this Program does NOT read: DoorOpenSensor and DoorClosedSensor.
// Those move when DoorOpenCmd moves, so reading them here would be feedback:
// the door would open, drop its own permission, close, and repeat.
DoorOpenCmd := OpenBtn AND RobotHome AND NOT TransferActive;
`

// The same Program as a rung: three contacts in series and one coil. This is
// what a door interlock looks like on a real machine's HMI, and it is the only
// Lab in the course whose logic fits a rung without being bent to fit.
const LADDER_STARTING: LadderDocument = {
  rungs: [
    {
      id: 'rung-1',
      comment: 'the door opens while OPEN is pressed. Which contacts are missing?',
      elements: [
        { kind: 'contact', tag: 'OpenBtn', negated: false },
        { kind: 'coil', tag: 'DoorOpenCmd', mode: 'coil' },
      ],
    },
  ],
}

const LADDER_REFERENCE: LadderDocument = {
  rungs: [
    {
      id: 'rung-1',
      comment: 'the request is OPEN, the robot at home, and no transfer running',
      elements: [
        { kind: 'contact', tag: 'OpenBtn', negated: false },
        { kind: 'contact', tag: 'RobotHome', negated: false },
        { kind: 'contact', tag: 'TransferActive', negated: true },
        { kind: 'coil', tag: 'DoorOpenCmd', mode: 'coil' },
      ],
    },
  ],
}

export const lab1: Lab = {
  id: 'lab-1-efem-door-interlock',
  number: 1,
  title: 'EFEM door interlock',
  briefing: [
    'The EFEM door guards the transfer chamber. It may only open when the robot is parked at HOME and no wafer transfer is running.',
    'Two permissives arrive from the EFEM as input Tags: RobotHome and TransferActive. If either one drops while the door is open, the door must close by itself — even if the operator is still holding OPEN.',
    'The door is a pneumatic cylinder: DoorOpenCmd TRUE drives it open over about 800 ms, and DoorOpenSensor comes on when it arrives. DoorClosedSensor is on while it is shut.',
    'This Lab is also the course\'s ladder Lab: switch the editor from Structured Text to Ladder and the same interlock is three contacts in series and one coil. A rung is a picture of a boolean equation, so it lowers to the Structured Text it pictures — the same checker, the same scan engine.',
  ],
  allowedTags: efemCell.tags.map((tag) => tag.name),
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  ladder: { starting: LADDER_STARTING, reference: LADDER_REFERENCE },
  cases: [
    {
      id: 'opens-when-safe',
      title: 'Opens when the robot is home and nothing is transferring',
      teaches: 'The happy path: button held, both permissives good, door arrives.',
      steps: [
        { kind: 'set', tag: 'OpenBtn', value: true, note: 'operator presses OPEN' },
        {
          kind: 'check',
          label: 'the door should reach the open sensor',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
        },
      ],
    },
    {
      id: 'blocked-during-transfer',
      title: 'Stays shut while a transfer is running',
      teaches: 'A permissive that is false must beat the button. This is the Case the starting Program fails.',
      steps: [
        { kind: 'set', tag: 'TransferActive', value: true, note: 'a wafer is moving inside' },
        { kind: 'set', tag: 'OpenBtn', value: true, note: 'operator presses OPEN anyway' },
        {
          kind: 'check',
          label: 'the command must stay FALSE',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: false, forMs: 500 },
        },
        {
          kind: 'check',
          label: 'the door must not move',
          expect: { kind: 'stays', tag: 'DoorOpenSensor', value: false, forMs: 500 },
        },
      ],
    },
    {
      id: 'blocked-robot-away',
      title: 'Stays shut while the robot is away from home',
      teaches: 'Same rule, other permissive: the arm is inside the chamber, so the door cannot open.',
      steps: [
        { kind: 'set', tag: 'RobotHome', value: false, note: 'the robot is reaching into the EFEM' },
        { kind: 'set', tag: 'OpenBtn', value: true },
        {
          kind: 'check',
          label: 'the door must stay shut',
          expect: { kind: 'stays', tag: 'DoorOpenSensor', value: false, forMs: 500 },
        },
      ],
    },
    {
      id: 'closes-when-permissive-drops',
      title: 'Closes by itself when the robot leaves home, OPEN still held',
      teaches: 'The interlock is re-evaluated every Scan, not once at the start. A latched request would keep the door open into a moving robot.',
      steps: [
        { kind: 'set', tag: 'OpenBtn', value: true },
        {
          kind: 'check',
          label: 'the door should open first',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
        },
        { kind: 'set', tag: 'RobotHome', value: false, note: 'the robot starts a transfer, button still held' },
        {
          kind: 'check',
          label: 'the command must drop even though OPEN is held',
          expect: { kind: 'becomes', tag: 'DoorOpenCmd', value: false, withinMs: 100 },
        },
        {
          kind: 'check',
          label: 'the door must shut again',
          expect: { kind: 'becomes', tag: 'DoorClosedSensor', value: true, withinMs: 2000 },
        },
      ],
    },
    {
      id: 'closes-when-transfer-starts',
      title: 'Closes by itself when a transfer starts, OPEN still held',
      teaches: 'The other permissive, mid-motion. The door has to reverse, not finish opening.',
      steps: [
        { kind: 'set', tag: 'OpenBtn', value: true },
        {
          kind: 'check',
          label: 'the door should open first',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
        },
        { kind: 'set', tag: 'TransferActive', value: true },
        {
          kind: 'check',
          label: 'the door must shut again',
          expect: { kind: 'becomes', tag: 'DoorClosedSensor', value: true, withinMs: 2000 },
        },
      ],
    },
    {
      id: 'reopens-when-clear',
      title: 'Opens again once the interlock clears, with OPEN still held',
      teaches: 'A request that was blocked must not be remembered as satisfied. Watch for a latch that never lets go.',
      steps: [
        { kind: 'set', tag: 'TransferActive', value: true },
        { kind: 'set', tag: 'OpenBtn', value: true },
        {
          kind: 'check',
          label: 'blocked while transferring',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: false, forMs: 300 },
        },
        { kind: 'set', tag: 'TransferActive', value: false, note: 'transfer finished' },
        {
          kind: 'check',
          label: 'the door should now open without a second press',
          expect: { kind: 'becomes', tag: 'DoorOpenSensor', value: true, withinMs: 2000 },
        },
      ],
    },
    {
      id: 'no-chatter',
      title: 'Holds the command steady while the door is open',
      teaches: 'The classic bug: reading the sensor the command moves. That door opens, drops its own permission, closes, and repeats forever.',
      steps: [
        { kind: 'set', tag: 'OpenBtn', value: true },
        { kind: 'advance', ms: 2000, note: 'let the door travel all the way' },
        {
          kind: 'check',
          label: 'the command must stay TRUE for the whole second while open',
          expect: { kind: 'stays', tag: 'DoorOpenCmd', value: true, forMs: 1000 },
        },
        {
          kind: 'check',
          label: 'and the door must still be open at the end of it',
          expect: { kind: 'equals', tag: 'DoorOpenSensor', value: true },
        },
      ],
    },
  ],
}
