# The E84 subset this Lab teaches

Lab 2 is a handshake. This page is what the handshake is, what the Cell
implements, and — in the last section — what it deliberately is not.

## Why a handshake at all

A carrier is 300 mm of plastic holding 25 wafers worth a few million dollars. It
is transferred between two machines that were built by different companies, do
not share software, and are both moving metal. Neither side may move on its own
authority: the vehicle must not lower a carrier onto a port that is not ready,
and the port must not declare itself ready on the strength of a signal it has
not seen.

So the transfer is a conversation with a fixed vocabulary. SEMI E84 is that
conversation for load ports; the standard calls the two sides **active** (the one
with the mechanism that moves) and **passive** (the one that presents a place for
the carrier to go).

## The signals here

Five each way, plus an emergency stop. Every one is a BOOL Tag in the Cell.

| Signal | Side | Meaning |
| --- | --- | --- |
| `VALID` | active | "My signals below are meaningful right now." |
| `CS_0` | active | "I am holding a carrier." |
| `TR_REQ` | active | "I want to transfer it." |
| `BUSY` | active | "The hoist is moving." |
| `COMPT` | active | "The transfer is complete." |
| `L_REQ` | passive | "Bring me a carrier." |
| `U_REQ` | passive | "Take this carrier away." |
| `READY` | passive | "I can transfer." |
| `HO_AVBL` | passive | "My hoist is available." |
| `ES` | safety | Emergency stop asserted. |

The vehicle will not start a transfer unless, at the same instant, `VALID` and
`TR_REQ` are up on its side and the *matching* request, `READY` and `HO_AVBL` are
up on yours. That `AND` of five conditions in one Scan is the whole lesson.

## What the Cell does

`src/station/mechanisms/ohtHandoff.ts` is the active side, scripted, with a phase
in a status word (`OhtPhase`):

```
Idle ──request──► Arriving ──arrival──► Ready ──permissives──► Transferring
  ▲                                       │                       │
  │                                    timeout                    ▼
  └── Leaving ◄── Raising ◄────────── Complete ◄──────────────────┘
                                      ▲ │
                                 ES / timeout ──► Aborting ──► Raising
```

1. **Idle → Arriving.** A request (`L_REQ` or `U_REQ`) is what summons a vehicle.
   Nothing arrives at a port that has not asked. Travel is an S-curve:
   `s(t) = t²(3 − 2t)`, zero velocity at both ends, 2.5 s end to end.
2. **Ready.** `VALID`, `TR_REQ` and `CS_0` go up. The vehicle waits for the
   passive side. If the request is not accompanied by `READY` and `HO_AVBL`
   within 4 s, it times out and leaves **with the carrier**.
3. **Transferring.** `BUSY` up, hoist down 0.9 s. The carrier changes hands only
   when the hoist reaches the bottom — a partial transfer moves nothing.
4. **Complete.** `COMPT` up. It stays up until the passive side drops its
   request. That falling edge is the last beat of the handshake.
5. **Raising → Leaving.** The hoist returns, then the vehicle drives away.

`ES` at any point drops the handshake and freezes the motion where it is. When
`ES` clears, the machine raises its hoist and leaves rather than resuming a
transfer nobody is guarding any more.

## Two things the model had to get right

**A pulse shorter than a Scan is invisible.** A Mechanism steps every 1 ms
substep, but a Program only samples the Tag table once per 10 ms Scan. The first
version of `COMPT` lasted one or two substeps: the mechanism raised it, the
passive side reacted within the same millisecond, and it fell again before any
Program could ever have seen it. Real equipment stretches completion signals for
exactly this reason, and so does this one — `COMPT` is held for a minimum of 40 ms
(4 Scans). If you write a Program that works here, a real one would not have
worked on a faster active side.

**Wanting a carrier and being able to accept one are different.** The reference
Program's `L_REQ` does not include `READY`:

```
L_REQ := NOT CarrierPresent AND NOT COMPT AND NOT ES;
READY := DoorClosedSensor AND NOT ES;
```

Folding readiness into the request looks tidier and is worse. A port whose door
is open still needs a FOUP delivered; what it must not do is claim to be ready.
With the permissive folded in, such a port simply never asks, the vehicle never
arrives, and the fault hides. Kept apart, the port asks, the vehicle arrives,
waits, times out, and leaves — which is a fault you can see, and what Test Case
`no-transfer-without-ready` checks for.

## What this is not

An honest list, because a portfolio that overstates its own fidelity is worth
less than one that does not:

- **Not compliant.** Real E84 has around twenty signals per side, including
  `CS_1`, `HO_1`/`HO_2`, `ES` as a contact pair, and separate vehicle/port
  identity conventions this model does not attempt.
- **No communication layer.** Real E84 runs over parallel I/O or a serial link
  with its own timing rules; here both sides read the same Tag table, so there is
  no latency, no cable, and no stuck-bit behaviour to discover.
- **One carrier, one port, one vehicle.** No `CS_1` (two carriers), no carrier ID,
  no vehicle-with-a-full-queue case.
- **No mechanical detail.** No docking, no clamp, no FOUP-door opening, no wafer
  mapping on arrival, none of which is a handshake problem but all of which is
  where the real failures live.
- **Timeouts are mine.** 4 s to transfer and 40 ms `COMPT` hold are teaching
  values, not published ones.

The useful claim is narrow and true: this is the *shape* of an equipment
handshake — two sides, permissives that must hold at the same instant, an edge
that ends the transaction, and a defined behaviour when the other side never
answers. That shape appears in E84, in E30 carrier management, in SECS/GEM
transaction layers, and in every interlock you will ever write.
