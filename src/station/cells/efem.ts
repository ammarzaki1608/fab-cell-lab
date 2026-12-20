import type { CellConfig } from '../types'
import { FULL_FOUP } from './foup'
import { HOME_POSE, TRANSFER_PIVOT, TRANSFER_STATIONS, TRANSFER_TIMING, transferOf } from './transfer'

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

    // --- Host interface and SEMI E10 state (Lab 5) ------------------------
    // The MES is a host, not a PLC: it writes requests and reads state. Every
    // one of these is a level the host holds, because that is what a host sends
    // — a bit that is on until the tool has done something about it.
    { name: 'HostScheduled', type: 'BOOL', direction: 'input', initial: true },
    { name: 'HostCarrierIn', type: 'BOOL', direction: 'input' },
    { name: 'HostStartLot', type: 'BOOL', direction: 'input' },
    { name: 'HostStopLot', type: 'BOOL', direction: 'input' },
    { name: 'HostRecipe', type: 'INT', direction: 'input', initial: 1 },
    {
      name: 'HostMode',
      type: 'INT',
      direction: 'input',
      initial: 0,
      // 'Mode' on the end because enumeration members share one namespace: in
      // IEC you would say 'E_HostMode.Engineering', and the type keeps them apart.
      enum: ['ProductionMode', 'EngineeringMode', 'MaintenanceMode'],
    },
    { name: 'ResetBtn', type: 'BOOL', direction: 'input' },

    /**
     * The six SEMI E10 equipment states, which is what availability is counted
     * against. Named rather than numbered: `E10State := Productive` reads as the
     * sentence it is, and a wrong state name is a load error, not a lost hour.
     */
    {
      name: 'E10State',
      type: 'INT',
      direction: 'output',
      initial: 0,
      enum: [
        'NonScheduled',
        'UnscheduledDowntime',
        'ScheduledDowntime',
        'Engineering',
        'Standby',
        'Productive',
      ],
    },
    { name: 'RecipeLoaded', type: 'INT', direction: 'output', initial: 1 },
    { name: 'ProcessTime', type: 'TIME', direction: 'output' },
    { name: 'WaferTarget', type: 'INT', direction: 'output', initial: 25 },
    { name: 'LotActive', type: 'BOOL', direction: 'output' },
    { name: 'LotsDone', type: 'INT', direction: 'output' },
    { name: 'Faulted', type: 'BOOL', direction: 'output' },
    /** Why the tool will not start a lot, visible where the host can ask. */
    { name: 'StartPermissive', type: 'BOOL', direction: 'output' },

    // --- Wafer transfer: slit valve, robot, aligner (Lab 6) ---------------
    // The gate between the EFEM and the process chamber: the same two-position
    // mechanism as the port door, told apart by its Tags.
    { name: 'SlitValveCmd', type: 'BOOL', direction: 'output' },
    { name: 'SlitValvePosition', type: 'REAL', direction: 'input' },
    { name: 'SlitValveOpenSensor', type: 'BOOL', direction: 'input' },
    { name: 'SlitValveClosedSensor', type: 'BOOL', direction: 'input', initial: true },

    // The two servo axes of the transfer robot, published as REAL — which is how
    // a real EFEM reports them, and how the Cell draws the arm without knowing
    // any kinematics. The station list below is the same list the Mechanism uses.
    {
      name: 'RobotStationCmd',
      type: 'INT',
      direction: 'output',
      initial: 0,
      enum: TRANSFER_STATIONS.map((station) => station.name),
    },
    { name: 'RobotTheta', type: 'REAL', direction: 'input', initial: HOME_POSE.theta },
    { name: 'RobotRadius', type: 'REAL', direction: 'input', initial: HOME_POSE.radius },
    {
      name: 'RobotAtStation',
      type: 'INT',
      direction: 'input',
      initial: 0,
      enum: TRANSFER_STATIONS.map((station) => station.name),
    },
    { name: 'RobotInPosition', type: 'BOOL', direction: 'input', initial: true },
    /** The arm is commanded into a shut slit valve and will not move. */
    { name: 'RobotBlocked', type: 'BOOL', direction: 'input' },

    // The vacuum gripper. `VacuumOk` is the switch, not the command: a wafer is
    // gripped when the switch says so, a quarter of a second after the command.
    { name: 'VacuumCmd', type: 'BOOL', direction: 'output' },
    { name: 'VacuumOk', type: 'BOOL', direction: 'input' },
    { name: 'WaferLost', type: 'BOOL', direction: 'input' },

    // The aligner behind the robot: it spins the wafer to find its notch.
    { name: 'AlignerStart', type: 'BOOL', direction: 'output' },
    { name: 'AlignerWaferPresent', type: 'BOOL', direction: 'input' },
    { name: 'AlignerDone', type: 'BOOL', direction: 'input' },
    /** Chuck angle in radians, so the spin is visible without the renderer guessing. */
    { name: 'AlignerAngle', type: 'REAL', direction: 'input' },
    { name: 'ChamberWaferPresent', type: 'BOOL', direction: 'input' },

    // Transfer controls and status (Lab 6).
    { name: 'TransferStart', type: 'BOOL', direction: 'input' },
    { name: 'TransferStep', type: 'INT', direction: 'output' },
    { name: 'TransferFault', type: 'BOOL', direction: 'output' },
    { name: 'TransferDone', type: 'BOOL', direction: 'output' },
    { name: 'VacuumAlarm', type: 'BOOL', direction: 'output' },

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

    // --- Process gas, pump and throttle (Lab 7) ---------------------------
    /**
     * The gauge's signal: counts of a 4–20 mA input, 0–27648, over a 0–10 mbar
     * span. This is all a PLC ever gets from a pressure gauge, and turning it
     * into millibar is the learner's job.
     */
    { name: 'PressureRaw', type: 'INT', direction: 'input', initial: 18801 },
    /**
     * What the chamber is really at. The renderer's gauge and the Test Cases
     * need it; a Program does not, and is told so if it asks.
     */
    {
      name: 'ChamberPressure',
      type: 'REAL',
      direction: 'input',
      initial: 6,
      hidden: true,
      hiddenNote:
        "'ChamberPressure' is hidden: it is the simulator's own record of the pressure, not a signal. A PLC reads the gauge through 'PressureRaw' and scales it itself.",
    },
    /** The learner's scaled pressure, in millibar. */
    { name: 'PressureMbar', type: 'REAL', direction: 'memory' },
    /** Where the host wants the chamber: a recipe parameter, not a Program value. */
    { name: 'PressureSetpoint', type: 'REAL', direction: 'input', initial: 0.3 },
    { name: 'ProcessStart', type: 'BOOL', direction: 'input' },
    { name: 'PumpCmd', type: 'BOOL', direction: 'output' },
    { name: 'PumpSpeed', type: 'REAL', direction: 'input' },
    { name: 'PumpReady', type: 'BOOL', direction: 'input' },
    { name: 'PumpFault', type: 'BOOL', direction: 'input' },
    { name: 'GasOn', type: 'BOOL', direction: 'output' },
    /** Process gas actually flowing, sccm. */
    { name: 'GasFlow', type: 'REAL', direction: 'input' },
    { name: 'ThrottleCmd', type: 'REAL', direction: 'output' },
    { name: 'ThrottlePosition', type: 'REAL', direction: 'input' },
    { name: 'ProcessStep', type: 'INT', direction: 'memory' },
    { name: 'ProcessFault', type: 'BOOL', direction: 'memory' },
    { name: 'PressureReady', type: 'BOOL', direction: 'memory' },

    // --- Full tool bring-up (Lab 8) ---------------------------------------
    // The capstone's own sequencer: one tool, one step number, one alarm. It
    // does not read the per-module steps above — a bring-up is not seven
    // Programs stapled together. ResetBtn stays the operator's button.
    /** The operator's start switch: the tool runs while it is on. */
    { name: 'ToolStart', type: 'BOOL', direction: 'input' },
    { name: 'ToolStep', type: 'INT', direction: 'memory' },
    /** Latched alarm: raised by the sequence, cleared only by the operator. */
    { name: 'ToolFault', type: 'BOOL', direction: 'memory' },
    { name: 'ToolDone', type: 'BOOL', direction: 'memory' },
    /** The process is over for the wafer in the chamber. */
    { name: 'ProcessDone', type: 'BOOL', direction: 'memory' },
    /** The processed wafer is back in its carrier. */
    { name: 'WaferHome', type: 'BOOL', direction: 'memory' },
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
    {
      kind: 'twoPosition',
      id: 'slitValve',
      travelMs: 500,
      commandTag: 'SlitValveCmd',
      positionTag: 'SlitValvePosition',
      extendedSensorTag: 'SlitValveOpenSensor',
      retractedSensorTag: 'SlitValveClosedSensor',
    },
    {
      // The chamber's vacuum: gas in, pump out, throttle between them.
      kind: 'vacuum',
      id: 'chamberVacuum',
    },
    {
      kind: 'waferTransfer',
      ...transferOf(FULL_FOUP.slots.length),
      baseX: TRANSFER_PIVOT.x,
      baseZ: TRANSFER_PIVOT.z,
      stations: TRANSFER_STATIONS,
      travelMs: TRANSFER_TIMING.travelMs,
      vacuumMs: TRANSFER_TIMING.vacuumMs,
      alignMs: TRANSFER_TIMING.alignMs,
    },
    { kind: 'ohtHandoff', id: 'oht', travelMs: 2500, hoistMs: 900, handoffTimeoutMs: 4000 },
  ],
}
