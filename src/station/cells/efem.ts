import type { CellConfig } from '../types'
import { FULL_FOUP } from './foup'

/**
 * The EFEM load port and the OHT that serves it — one Cell, shared by every Lab.
 *
 * Real equipment is one machine: the same port that interlocks its door is the
 * one an overhead vehicle hands a carrier to. Splitting them into two Cells
 * would make each Lab tidier and the model a lie, so the handoff signals exist
 * in every Lab and simply stay quiet where a Program does not ask for a
 * carrier.
 */
export const efemCell: CellConfig = {
  name: 'EFEM load port',
  scanPeriodMs: 10,
  substepMs: 1,
  tags: [
    // --- Door interlock (Lab 1) -------------------------------------------
    { name: 'OpenBtn', type: 'BOOL', direction: 'input' },
    // Driven by the EFEM's robot in a later ticket; a PLC only sees the input.
    { name: 'RobotHome', type: 'BOOL', direction: 'input', initial: true },
    { name: 'TransferActive', type: 'BOOL', direction: 'input' },
    { name: 'DoorOpenCmd', type: 'BOOL', direction: 'output' },
    { name: 'DoorPosition', type: 'REAL', direction: 'input' },
    { name: 'DoorOpenSensor', type: 'BOOL', direction: 'input' },
    { name: 'DoorClosedSensor', type: 'BOOL', direction: 'input', initial: true },

    // --- Carrier clamp and dock plate (Lab 3) -----------------------------
    // Two pneumatic actuators with one stroke each — the same mechanism code as
    // the door, told apart by their Tags.
    { name: 'ClampCmd', type: 'BOOL', direction: 'output' },
    { name: 'ClampPosition', type: 'REAL', direction: 'input' },
    { name: 'ClampClosedSensor', type: 'BOOL', direction: 'input' },
    { name: 'ClampOpenSensor', type: 'BOOL', direction: 'input', initial: true },
    { name: 'DockCmd', type: 'BOOL', direction: 'output' },
    { name: 'DockPosition', type: 'REAL', direction: 'input' },
    { name: 'DockInSensor', type: 'BOOL', direction: 'input' },
    { name: 'DockOutSensor', type: 'BOOL', direction: 'input', initial: true },

    // --- Sequence controls and status (Lab 3) -----------------------------
    { name: 'LoadStart', type: 'BOOL', direction: 'input' },
    { name: 'UnloadStart', type: 'BOOL', direction: 'input' },
    { name: 'SequenceStep', type: 'INT', direction: 'output' },
    { name: 'SequenceFault', type: 'BOOL', direction: 'output' },

    // --- Wafer mapping (Lab 4) --------------------------------------------
    // The sensor rides the port door and reports one slot at a time. It has no
    // memory: what it saw at slot 1 is gone by slot 2, so the map the Program
    // keeps is the only map there is.
    { name: 'MapSlot', type: 'INT', direction: 'input' },
    { name: 'MapWafer', type: 'BOOL', direction: 'input' },
    { name: 'MapSkewed', type: 'BOOL', direction: 'input' },
    { name: 'MapSweepDone', type: 'BOOL', direction: 'input' },
    /** ARRAY[1..25] OF BOOL — the map the learner fills in. */
    { name: 'SlotMap', type: 'BOOL', direction: 'output', arrayLength: 25, arrayFrom: 1 },
    { name: 'WaferCount', type: 'INT', direction: 'output' },
    // A FOR loop counts with an INT Tag here, not with a local: this engine has
    // no plain locals yet, and a slot counter on the HMI is no bad thing.
    { name: 'MapIndex', type: 'INT', direction: 'output' },
    { name: 'MapDone', type: 'BOOL', direction: 'output' },
    { name: 'MapCross', type: 'BOOL', direction: 'output' },
    /** A carrier the robot may touch: mapped, not cross-slotted, not faulted. */
    { name: 'CarrierReady', type: 'BOOL', direction: 'output' },

    // --- E84 handoff, active side (driven by the Cell) ---------------------
    { name: 'VALID', type: 'BOOL', direction: 'input' },
    { name: 'CS_0', type: 'BOOL', direction: 'input' },
    { name: 'TR_REQ', type: 'BOOL', direction: 'input' },
    { name: 'BUSY', type: 'BOOL', direction: 'input' },
    { name: 'COMPT', type: 'BOOL', direction: 'input' },
    { name: 'ES', type: 'BOOL', direction: 'input' },
    { name: 'CarrierPresent', type: 'BOOL', direction: 'input' },
    { name: 'VehiclePosition', type: 'REAL', direction: 'input', initial: 0 },
    { name: 'HoistPosition', type: 'REAL', direction: 'input', initial: 0 },
    { name: 'HoistDownSensor', type: 'BOOL', direction: 'input' },
    { name: 'HoistUpSensor', type: 'BOOL', direction: 'input', initial: true },
    { name: 'OhtPhase', type: 'INT', direction: 'input' },
    { name: 'HandoffTimeout', type: 'BOOL', direction: 'input' },

    // --- E84 handoff, passive side (the learner's Program) ----------------
    { name: 'L_REQ', type: 'BOOL', direction: 'output' },
    { name: 'U_REQ', type: 'BOOL', direction: 'output' },
    { name: 'READY', type: 'BOOL', direction: 'output' },
    { name: 'HO_AVBL', type: 'BOOL', direction: 'output' },
  ],
  mechanisms: [
    {
      kind: 'twoPosition',
      id: 'loadPortDoor',
      travelMs: 800,
      commandTag: 'DoorOpenCmd',
      positionTag: 'DoorPosition',
      extendedSensorTag: 'DoorOpenSensor',
      retractedSensorTag: 'DoorClosedSensor',
    },
    {
      kind: 'twoPosition',
      id: 'carrierClamp',
      travelMs: 500,
      commandTag: 'ClampCmd',
      positionTag: 'ClampPosition',
      extendedSensorTag: 'ClampClosedSensor',
      retractedSensorTag: 'ClampOpenSensor',
    },
    {
      kind: 'twoPosition',
      id: 'dockPlate',
      travelMs: 1200,
      commandTag: 'DockCmd',
      positionTag: 'DockPosition',
      extendedSensorTag: 'DockInSensor',
      retractedSensorTag: 'DockOutSensor',
    },
    {
      kind: 'foupMapper',
      id: 'foupMapper',
      slotCount: 25,
      slots: FULL_FOUP.slots,
      skewedCarrierSlot: FULL_FOUP.skewed ?? null,
      slotTag: 'MapSlot',
      waferTag: 'MapWafer',
      skewedTag: 'MapSkewed',
      sweepDoneTag: 'MapSweepDone',
      doorPositionTag: 'DoorPosition',
      dockedTag: 'DockInSensor',
    },
    { kind: 'ohtHandoff', id: 'oht', travelMs: 2500, hoistMs: 900, handoffTimeoutMs: 4000 },
  ],
}
