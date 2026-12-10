import { poseOf, type TransferStation, type WaferTransferConfig } from '../mechanisms/waferTransfer'

/**
 * Where the robot's stations are, in the Cell's own metres.
 *
 * These numbers are shared: the Mechanism uses them to work out the two servo
 * axes, and the renderer uses the same list to draw the aligner chuck and the
 * chamber. One source, because an arm that reaches for a chuck that is not there
 * is a bug no test would find.
 *
 * The order is the numeric value of the `RobotStationCmd` Tag, so Home is 0.
 */
export const TRANSFER_STATIONS: readonly TransferStation[] = [
  { name: 'Home', x: 0.2, z: 0.08 },
  { name: 'LoadPort', x: 0.0, z: 0.34 },
  { name: 'Aligner', x: -0.3, z: 0.1 },
  { name: 'Chamber', x: 0.0, z: -0.22 },
]

/** The arm's pivot, in the wafer plane. */
export const TRANSFER_PIVOT = { x: -0.02, z: 0.1 } as const

/**
 * How the module moves. A station-to-station move is 1.1 s — a real EFEM robot
 * is much faster, but the wrist and the vacuum need to be visible for a learner
 * to see them.
 */
export const TRANSFER_TIMING = { travelMs: 1100, vacuumMs: 250, alignMs: 700 } as const

export const transferOf = (portWafers: number): WaferTransferConfig => ({
  id: 'waferTransfer',
  baseX: TRANSFER_PIVOT.x,
  baseZ: TRANSFER_PIVOT.z,
  stations: TRANSFER_STATIONS,
  stationCommandTag: 'RobotStationCmd',
  thetaTag: 'RobotTheta',
  radiusTag: 'RobotRadius',
  atStationTag: 'RobotAtStation',
  inPositionTag: 'RobotInPosition',
  blockedTag: 'RobotBlocked',
  vacuumCommandTag: 'VacuumCmd',
  vacuumOkTag: 'VacuumOk',
  waferLostTag: 'WaferLost',
  alignerStartTag: 'AlignerStart',
  alignerWaferTag: 'AlignerWaferPresent',
  alignerDoneTag: 'AlignerDone',
  alignerAngleTag: 'AlignerAngle',
  chamberWaferTag: 'ChamberWaferPresent',
  doorOpenTag: 'DoorOpenSensor',
  dockedTag: 'DockInSensor',
  slitValveOpenTag: 'SlitValveOpenSensor',
  travelMs: TRANSFER_TIMING.travelMs,
  vacuumMs: TRANSFER_TIMING.vacuumMs,
  alignMs: TRANSFER_TIMING.alignMs,
  portWafers,
})

/**
 * Where the arm is before anything has moved. The Cell declares these as the
 * initial values of its two axis Tags, so the arm is drawn at home before the
 * first Scan instead of collapsed at its pivot, and a test keeps them honest.
 */
export const HOME_POSE = poseOf(transferOf(0), 0)
