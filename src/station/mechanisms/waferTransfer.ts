import type { Mechanism, MechanismIo } from './types'
import { profileFor } from './twoPosition'

/**
 * The EFEM transfer robot, its vacuum gripper and the aligner behind it.
 *
 * One mechanism for all three because they are one module: the robot that picks
 * a wafer is the robot that places it on the aligner chuck, and the chuck cannot
 * know a wafer is on it without the robot that put it there. Splitting them would
 * mean two Mechanisms writing one sensor, which is the bug this engine exists to
 * make visible.
 *
 * The robot is a two-link arm on a pivot: `theta` decides which station it faces,
 * `radius` how far it reaches. Both are real servo axes, so both are published as
 * REAL Tags — which is also how the renderer draws the arm without knowing
 * anything about kinematics.
 *
 * The lesson is in the vacuum switch. Gripping a wafer is not true because the
 * Program asked for it: it is true when the switch sees vacuum, a couple of
 * hundred milliseconds later, and only then. A Program that moves on the command
 * carries an empty blade for the rest of the transfer, and every sensor
 * downstream tells the truth about it.
 */

export interface TransferStation {
  readonly name: string
  /** Wafer-plane position, in the same frame the cell dimensions use. */
  readonly x: number
  readonly z: number
}

export interface WaferTransferConfig {
  readonly id: string
  /** The arm's pivot, in the wafer plane. */
  readonly baseX: number
  readonly baseZ: number
  readonly stations: readonly TransferStation[]
  /** INT Tag: which station the arm is commanded to. */
  readonly stationCommandTag: string
  /** REAL Tags: the two servo axes, for the renderer and for the HMI. */
  readonly thetaTag: string
  readonly radiusTag: string
  /** INT Tag: the station the arm is actually at. */
  readonly atStationTag: string
  readonly inPositionTag: string
  /** TRUE when the arm is commanded through a shut slit valve and cannot move. */
  readonly blockedTag: string
  readonly vacuumCommandTag: string
  readonly vacuumOkTag: string
  readonly waferLostTag: string
  readonly alignerStartTag: string
  readonly alignerWaferTag: string
  readonly alignerDoneTag: string
  /** The chuck's angle, in radians: what makes the aligner look like it spins. */
  readonly alignerAngleTag: string
  readonly chamberWaferTag: string
  /** The port is only reachable with its door open and its carrier docked. */
  readonly doorOpenTag: string
  readonly dockedTag: string
  readonly slitValveOpenTag: string
  readonly travelMs: number
  /** How long the vacuum takes to pull a wafer onto the blade. */
  readonly vacuumMs: number
  readonly alignMs: number
  /** How many wafers the carrier in the port holds. */
  readonly portWafers: number
}

export interface StationPose {
  readonly index: number
  readonly theta: number
  readonly radius: number
}

const HOME = 0

/** Which station a name refers to, or -1. */
export function stationIndex(config: WaferTransferConfig, name: string): number {
  return config.stations.findIndex((station) => station.name.toUpperCase() === name.toUpperCase())
}

/**
 * Polar coordinates of a station from the pivot. `theta` is measured from +Z
 * towards +X, so the load port (in front of the tool) is near zero and the
 * process chamber (behind the slit valve) is near 180°.
 */
export function poseOf(config: WaferTransferConfig, index: number): StationPose {
  const station = config.stations[index] ?? config.stations[HOME]!
  const dx = station.x - config.baseX
  const dz = station.z - config.baseZ
  return { index, theta: Math.atan2(dx, dz), radius: Math.hypot(dx, dz) }
}

/** The shorter way round: a robot arm does not unwind 340° to make a 20° move. */
function lerpAngle(from: number, to: number, t: number): number {
  let delta = (to - from) % (Math.PI * 2)
  if (delta > Math.PI) delta -= Math.PI * 2
  if (delta < -Math.PI) delta += Math.PI * 2
  return from + delta * t
}

/** An arm reaches its commanded station once the profile has effectively settled. */
const SETTLED = 0.995

export function createWaferTransfer(config: WaferTransferConfig): Mechanism {
  const profile = profileFor(config.travelMs)
  const chamberIndex = stationIndex(config, 'Chamber')
  const alignerIndex = stationIndex(config, 'Aligner')
  const portIndex = stationIndex(config, 'LoadPort')

  const home = poseOf(config, HOME)
  let theta = home.theta
  let radius = home.radius
  let at = HOME
  let move: { index: number; s: number; v: number; from: StationPose; to: StationPose } | null = null

  let carrying = false
  let vacuumMs = 0
  let lost = false
  let portWafers = config.portWafers
  let alignerWafer = false
  let aligned = false
  let alignMs = 0
  let alignAngle = 0
  let chamberWafer = false

  const placeAt = (index: number): boolean => {
    if (index === portIndex) {
      portWafers += 1
      return true
    }
    if (index === alignerIndex) {
      alignerWafer = true
      aligned = false
      alignMs = 0
      alignAngle = 0
      return true
    }
    if (index === chamberIndex) {
      chamberWafer = true
      return true
    }
    // Home is not a place. Letting go over it drops the wafer on the floor.
    return false
  }

  const takeFrom = (index: number): boolean => {
    if (index === portIndex) {
      if (portWafers <= 0) return false
      portWafers -= 1
      return true
    }
    if (index === alignerIndex) {
      if (!alignerWafer) return false
      alignerWafer = false
      // Taking the wafer away does not un-align it: the alignment belongs to
      // that wafer. The next one to arrive is what clears the flag.
      alignMs = 0
      return true
    }
    if (index === chamberIndex) {
      if (!chamberWafer) return false
      chamberWafer = false
      return true
    }
    return false
  }

  return {
    tags: [
      config.stationCommandTag,
      config.thetaTag,
      config.radiusTag,
      config.atStationTag,
      config.inPositionTag,
      config.blockedTag,
      config.vacuumCommandTag,
      config.vacuumOkTag,
      config.waferLostTag,
      config.alignerStartTag,
      config.alignerWaferTag,
      config.alignerDoneTag,
      config.alignerAngleTag,
      config.chamberWaferTag,
      config.slitValveOpenTag,
    ],
    reset() {
      const rest = poseOf(config, HOME)
      theta = rest.theta
      radius = rest.radius
      at = HOME
      move = null
      carrying = false
      vacuumMs = 0
      lost = false
      portWafers = config.portWafers
      alignerWafer = false
      aligned = false
      alignMs = 0
      alignAngle = 0
      chamberWafer = false
    },

    step(dtMs: number, io: MechanismIo) {
      const dt = dtMs / 1000
      const commanded = Math.round(Number(io.read(config.stationCommandTag) ?? HOME))
      const target = commanded >= 0 && commanded < config.stations.length ? commanded : HOME
      const valveOpen = io.read(config.slitValveOpenTag) === true

      // --- The slit valve is the only way in, and the only way out ----------
      // The arm does not move through a shut gate in either direction. A real
      // tool would have crashed; the simulator stalls the arm and says so,
      // which is kinder and just as unambiguous. Shutting the gate on a full
      // arm is the worse half of this: the wafer would be dragged out through
      // a wall, and nothing else in the Cell would notice.
      const crossingGate = (target === chamberIndex) !== (at === chamberIndex)
      const blocked = crossingGate && !valveOpen
      io.write(config.blockedTag, blocked)

      if (blocked) {
        move = null
      } else if (target !== at && (move === null || move.index !== target)) {
        move = { index: target, s: 0, v: 0, from: { index: at, theta, radius }, to: poseOf(config, target) }
      }

      if (move !== null) {
        move.v += (profile.stiffness * (1 - move.s) - profile.damping * move.v) * dt
        if (move.v > profile.maxVelocity) move.v = profile.maxVelocity
        if (move.v < -profile.maxVelocity) move.v = -profile.maxVelocity
        move.s += move.v * dt
        if (move.s >= SETTLED) {
          theta = move.to.theta
          radius = move.to.radius
          at = move.index
          move = null
        } else {
          theta = lerpAngle(move.from.theta, move.to.theta, move.s)
          radius = move.from.radius + (move.to.radius - move.from.radius) * move.s
        }
      }

      const inPosition = move === null && at === target
      const vacuumCmd = io.read(config.vacuumCommandTag) === true
      vacuumMs = vacuumCmd ? vacuumMs + dtMs : 0

      // --- Pick and place ---------------------------------------------------
      // A pick only happens standing still, and only once the vacuum has built.
      // That is the whole interlock: a command is an intention, a switch is a fact.
      if (inPosition && vacuumCmd && !carrying && vacuumMs >= config.vacuumMs) {
        if (at === portIndex) {
          const reachable = io.read(config.doorOpenTag) === true && io.read(config.dockedTag) === true
          if (reachable && takeFrom(at)) carrying = true
        } else if (takeFrom(at)) {
          carrying = true
        }
      }
      if (inPosition && !vacuumCmd && carrying) {
        carrying = false
        if (!placeAt(at)) lost = true
      }

      // --- The vacuum switch ------------------------------------------------
      // Vacuum holds while the pump is running and a wafer is on the blade. It
      // is written here, so an operator can force it: a switch that reads no
      // vacuum with a wafer on the blade is a vacuum failure, and the wafer goes.
      const holding = carrying && vacuumCmd && vacuumMs >= config.vacuumMs
      io.write(config.vacuumOkTag, holding)
      if (carrying && io.read(config.vacuumOkTag) !== true) {
        carrying = false
        lost = true
      }

      // --- The aligner ------------------------------------------------------
      if (alignerWafer && !aligned && io.read(config.alignerStartTag) === true) {
        alignMs += dtMs
        // Two turns while it looks for the notch: enough to read as a spin.
        alignAngle = (alignMs / config.alignMs) * Math.PI * 4
        if (alignMs >= config.alignMs) aligned = true
      }

      io.write(config.thetaTag, Math.round(theta * 1e6) / 1e6)
      io.write(config.radiusTag, Math.round(radius * 1e6) / 1e6)
      io.write(config.atStationTag, at)
      io.write(config.inPositionTag, inPosition)
      io.write(config.alignerWaferTag, alignerWafer)
      io.write(config.alignerDoneTag, aligned)
      io.write(config.alignerAngleTag, Math.round(alignAngle * 1e3) / 1e3)
      io.write(config.chamberWaferTag, chamberWafer)
      io.write(config.waferLostTag, lost)
    },
  }
}
