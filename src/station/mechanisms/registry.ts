import type { Mechanism, MechanismConfig } from './types'
import { createFoupMapper } from './foupMapper'
import { createOhtHandoff } from './ohtHandoff'
import { createWaferTransfer, type TransferStation } from './waferTransfer'
import { createTwoPosition } from './twoPosition'
import { VACUUM_DEFAULTS, createVacuum } from './vacuum'

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' ? value : fallback

const tagOr = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback

const stationsOr = (value: unknown): readonly TransferStation[] =>
  Array.isArray(value) ? (value as readonly TransferStation[]) : []

export function createMechanism(config: MechanismConfig): Mechanism {
  switch (config.kind) {
    case 'twoPosition':
      return createTwoPosition({
        id: config.id,
        travelMs: numberOr(config.travelMs, 800),
        commandTag: tagOr(config.commandTag, 'DoorOpenCmd'),
        positionTag: tagOr(config.positionTag, 'DoorPosition'),
        extendedSensorTag: tagOr(config.extendedSensorTag, 'DoorOpenSensor'),
        retractedSensorTag: tagOr(config.retractedSensorTag, 'DoorClosedSensor'),
      })
    case 'ohtHandoff':
      return createOhtHandoff({
        id: config.id,
        travelMs: numberOr(config.travelMs, 2500),
        hoistMs: numberOr(config.hoistMs, 900),
        handoffTimeoutMs: numberOr(config.handoffTimeoutMs, 4000),
        completeHoldMs: numberOr(config.completeHoldMs, 40),
      })
    case 'foupMapper':
      return createFoupMapper({
        id: config.id,
        slotCount: numberOr(config.slotCount, 25),
        slots: Array.isArray(config.slots) ? (config.slots as readonly number[]) : [],
        skewedCarrierSlot: typeof config.skewedCarrierSlot === 'number' ? config.skewedCarrierSlot : null,
        slotTag: tagOr(config.slotTag, 'MapSlot'),
        waferTag: tagOr(config.waferTag, 'MapWafer'),
        skewedTag: tagOr(config.skewedTag, 'MapSkewed'),
        sweepDoneTag: tagOr(config.sweepDoneTag, 'MapSweepDone'),
        doorPositionTag: tagOr(config.doorPositionTag, 'DoorPosition'),
        dockedTag: tagOr(config.dockedTag, 'DockInSensor'),
      })
    case 'waferTransfer':
      return createWaferTransfer({
        id: config.id,
        baseX: numberOr(config.baseX, 0),
        baseZ: numberOr(config.baseZ, 0),
        stations: stationsOr(config.stations),
        stationCommandTag: tagOr(config.stationCommandTag, 'RobotStationCmd'),
        thetaTag: tagOr(config.thetaTag, 'RobotTheta'),
        radiusTag: tagOr(config.radiusTag, 'RobotRadius'),
        atStationTag: tagOr(config.atStationTag, 'RobotAtStation'),
        inPositionTag: tagOr(config.inPositionTag, 'RobotInPosition'),
        blockedTag: tagOr(config.blockedTag, 'RobotBlocked'),
        vacuumCommandTag: tagOr(config.vacuumCommandTag, 'VacuumCmd'),
        vacuumOkTag: tagOr(config.vacuumOkTag, 'VacuumOk'),
        waferLostTag: tagOr(config.waferLostTag, 'WaferLost'),
        alignerStartTag: tagOr(config.alignerStartTag, 'AlignerStart'),
        alignerWaferTag: tagOr(config.alignerWaferTag, 'AlignerWaferPresent'),
        alignerDoneTag: tagOr(config.alignerDoneTag, 'AlignerDone'),
        alignerAngleTag: tagOr(config.alignerAngleTag, 'AlignerAngle'),
        chamberWaferTag: tagOr(config.chamberWaferTag, 'ChamberWaferPresent'),
        doorOpenTag: tagOr(config.doorOpenTag, 'DoorOpenSensor'),
        dockedTag: tagOr(config.dockedTag, 'DockInSensor'),
        slitValveOpenTag: tagOr(config.slitValveOpenTag, 'SlitValveOpenSensor'),
        travelMs: numberOr(config.travelMs, 1100),
        vacuumMs: numberOr(config.vacuumMs, 250),
        alignMs: numberOr(config.alignMs, 700),
        portWafers: numberOr(config.portWafers, 0),
      })
    case 'vacuum': {
      const d = VACUUM_DEFAULTS
      return createVacuum({
        id: config.id,
        volumeLitres: numberOr(config.volumeLitres, d.volumeLitres),
        pumpSpeedLps: numberOr(config.pumpSpeedLps, d.pumpSpeedLps),
        basePressureMbar: numberOr(config.basePressureMbar, d.basePressureMbar),
        gasSccm: numberOr(config.gasSccm, d.gasSccm),
        sccmToMbarLitres: numberOr(config.sccmToMbarLitres, d.sccmToMbarLitres),
        pumpSpinUpMs: numberOr(config.pumpSpinUpMs, d.pumpSpinUpMs),
        gasRampMs: numberOr(config.gasRampMs, d.gasRampMs),
        throttleLagMs: numberOr(config.throttleLagMs, d.throttleLagMs),
        filterMs: numberOr(config.filterMs, d.filterMs),
        startPressureMbar: numberOr(config.startPressureMbar, d.startPressureMbar),
        gaugeSpanMbar: numberOr(config.gaugeSpanMbar, d.gaugeSpanMbar),
        gaugeCounts: numberOr(config.gaugeCounts, d.gaugeCounts),
        gaugeLiveZero: numberOr(config.gaugeLiveZero, d.gaugeLiveZero),
        pressureTag: tagOr(config.pressureTag, 'ChamberPressure'),
        rawTag: tagOr(config.rawTag, 'PressureRaw'),
        pumpCommandTag: tagOr(config.pumpCommandTag, 'PumpCmd'),
        pumpSpeedTag: tagOr(config.pumpSpeedTag, 'PumpSpeed'),
        pumpReadyTag: tagOr(config.pumpReadyTag, 'PumpReady'),
        pumpFaultTag: tagOr(config.pumpFaultTag, 'PumpFault'),
        gasCommandTag: tagOr(config.gasCommandTag, 'GasOn'),
        gasFlowTag: tagOr(config.gasFlowTag, 'GasFlow'),
        throttleCommandTag: tagOr(config.throttleCommandTag, 'ThrottleCmd'),
        throttlePositionTag: tagOr(config.throttlePositionTag, 'ThrottlePosition'),
      })
    }
    default:
      throw new Error(`Unknown Mechanism kind '${config.kind}'`)
  }
}
