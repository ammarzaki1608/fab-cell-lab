import type { Lab } from './types'
import { efemCell } from '../cells/efem'

const STARTING = `// Lab 2 — E84 handoff
// Everything is TRUE, so the vehicle is always welcome and always wanted.
// Get a carrier to the port and keep it there.
READY := TRUE;
L_REQ := TRUE;
U_REQ := TRUE;
HO_AVBL := TRUE;
DoorOpenCmd := TRUE;
`

const REFERENCE = `// Lab 2 reference — a passive side that answers instead of shouting.
//
// READY is the AND of every permissive the port has. It is not an opinion.
READY := DoorClosedSensor AND NOT ES;

// Wanting a carrier and being able to accept one are different things. The
// request says what the port WANTS — a port whose door is open still needs a
// FOUP delivered, it just cannot take it yet, and the vehicle will wait while
// READY keeps it honest. Fold READY into this and a port that is not ready
// never asks at all, which hides the fault instead of reporting it.
// Each request drops on COMPT: that falling edge tells the vehicle to go.
L_REQ := NOT CarrierPresent AND NOT COMPT AND NOT ES;
U_REQ := CarrierPresent AND NOT COMPT AND NOT ES;

// HO_AVBL is a permissive, not a "nothing is here" test. The port has to
// declare its hoist available for an unload too, or it can never give back a
// carrier it is already holding.
HO_AVBL := READY;

// Lab 2 is the handshake. Opening the FOUP door belongs to the EFEM sequence.
DoorOpenCmd := FALSE;
`

export const lab2: Lab = {
  id: 'lab-2-e84-handoff',
  number: 2,
  title: 'E84 handoff with the OHT',
  briefing: [
    'An overhead vehicle (OHT) carries FOUPs along a rail and sets one down on the load port. Setting a carrier down is not one signal: it is a handshake with two sides. Here you write the port side; the Cell plays the vehicle.',
    'The vehicle is the ACTIVE side and speaks five signals: VALID (its signals can be trusted), CS_0 (it is holding a carrier), TR_REQ (it wants to transfer), BUSY (it is moving the hoist), COMPT (the transfer is done).',
    'You are the PASSIVE side with four: L_REQ (please bring a carrier), U_REQ (please take this one away), READY (I can transfer), HO_AVBL (my hoist is available). ES is an emergency stop from the Cell. A request is also what summons a vehicle — nothing comes until you ask.',
    'Two rules trip people up. A request must drop when COMPT comes up, or the vehicle sits there until it times out and leaves with your carrier. And the vehicle will not move a carrier unless READY and HO_AVBL are both true at the same instant as your request.',
    'This is a teaching subset of SEMI E84 — five signals each way, one carrier, no communication timeouts. Real E84 has twenty signals, and no equipment would accept this language. It is here to teach you the shape of a handshake.',
  ],
  allowedTags: efemCell.tags.map((tag) => tag.name),
  cell: efemCell,
  starting: STARTING,
  reference: REFERENCE,
  cases: [
    {
      id: 'load-completes',
      title: 'A carrier is set down, and stays down',
      teaches: 'The happy path: the vehicle arrives, lowers its hoist, releases the carrier, and retracts. CarrierPresent is the port sensor — it is the only proof that the carrier is really there.',
      steps: [
        {
          kind: 'check',
          label: 'the vehicle should set its carrier down',
          expect: { kind: 'becomes', tag: 'CarrierPresent', value: true, withinMs: 9000 },
        },
        {
          kind: 'check',
          label: 'and release it from the hoist',
          expect: { kind: 'equals', tag: 'CS_0', value: false },
        },
        {
          kind: 'check',
          label: 'the hoist should retract once the handshake is over',
          expect: { kind: 'becomes', tag: 'HoistUpSensor', value: true, withinMs: 4000 },
        },
        {
          kind: 'check',
          label: 'the carrier must stay on the port',
          expect: { kind: 'stays', tag: 'CarrierPresent', value: true, forMs: 600 },
        },
      ],
    },
    {
      id: 'request-drops-on-compt',
      title: 'The request drops when the transfer completes',
      teaches: 'COMPT is not a receipt to ignore. While L_REQ is still up the vehicle holds station, then gives up: HandoffTimeout rising is the equipment telling you the handshake was never finished.',
      steps: [
        {
          kind: 'check',
          label: 'the handoff must not time out',
          expect: { kind: 'stays', tag: 'HandoffTimeout', value: false, forMs: 7000 },
        },
        {
          kind: 'check',
          label: 'the carrier should be delivered',
          expect: { kind: 'equals', tag: 'CarrierPresent', value: true },
        },
      ],
    },
    {
      id: 'no-transfer-without-ready',
      title: 'No transfer while the port is not ready',
      teaches: 'READY is the AND of the port permissives. Take one away — here the port door is open — and the vehicle refuses, waits, then leaves with its carrier instead of dropping it on you.',
      steps: [
        { kind: 'set', tag: 'DoorClosedSensor', value: false, note: 'the port door is open' },
        {
          kind: 'check',
          label: 'the vehicle must not transfer',
          expect: { kind: 'stays', tag: 'CarrierPresent', value: false, forMs: 2500 },
        },
        {
          kind: 'check',
          label: 'and it should time out instead of hanging there',
          expect: { kind: 'becomes', tag: 'HandoffTimeout', value: true, withinMs: 9000 },
        },
      ],
    },
    {
      id: 'unload-returns-the-carrier',
      title: 'The port asks for its carrier back',
      teaches: 'The same port must work in both directions. When CarrierPresent is true the request changes from L_REQ to U_REQ, and the vehicle comes back for the carrier it left.',
      steps: [
        {
          kind: 'check',
          label: 'a carrier arrives first',
          expect: { kind: 'becomes', tag: 'CarrierPresent', value: true, withinMs: 9000 },
        },
        {
          kind: 'check',
          label: 'the port should then ask for it to be taken away',
          expect: { kind: 'becomes', tag: 'U_REQ', value: true, withinMs: 3000 },
        },
        {
          kind: 'check',
          label: 'and the vehicle should collect it',
          expect: { kind: 'becomes', tag: 'CarrierPresent', value: false, withinMs: 12000 },
        },
        {
          kind: 'check',
          label: 'the request drops again once the carrier is gone',
          expect: { kind: 'equals', tag: 'U_REQ', value: false },
        },
      ],
    },
    {
      id: 'door-stays-shut-during-handoff',
      title: 'The port door stays shut while a carrier is in transit',
      teaches: 'A carrier is set down onto the shelf through a closed port. Opening the door because a handoff is happening is how a FOUP ends up on the floor.',
      steps: [
        {
          kind: 'check',
          label: 'the port door must not open',
          expect: { kind: 'stays', tag: 'DoorOpenSensor', value: false, forMs: 6000 },
        },
      ],
    },
    {
      id: 'es-aborts-the-handoff',
      title: 'An emergency stop aborts the handoff',
      teaches: 'ES is not a suggestion. The passive side drops READY and both requests, the vehicle abandons the transfer, and no carrier changes hands through a half-finished handshake.',
      steps: [
        { kind: 'advance', ms: 2600, note: 'the vehicle arrives' },
        { kind: 'set', tag: 'ES', value: true, note: 'emergency stop' },
        {
          kind: 'check',
          label: 'READY must drop while ES is on',
          expect: { kind: 'stays', tag: 'READY', value: false, forMs: 400 },
        },
        {
          kind: 'check',
          label: 'no carrier may be delivered',
          expect: { kind: 'stays', tag: 'CarrierPresent', value: false, forMs: 1500 },
        },
        {
          kind: 'check',
          label: 'and the port must stop asking',
          expect: { kind: 'stays', tag: 'L_REQ', value: false, forMs: 1000 },
        },
      ],
    },
  ],
}
