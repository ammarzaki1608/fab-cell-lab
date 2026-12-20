import type { Mechanism, MechanismIo, PlantFault } from './types'

/**
 * A two-position pneumatic actuator: a clamp, a dock plate, a door. It has two
 * end stops, one command, one position and two truth-telling seat sensors.
 *
 * The difference between a clamp and a dock plate is a stroke and a travel time,
 * so they share this code and are told apart by nothing but configuration. What
 * they must never share is a Tag: two actuators writing one position Tag would
 * look correct in any test that only ever drove one of them.
 */
export interface TwoPositionConfig {
  readonly id: string
  readonly travelMs: number
  readonly commandTag: string
  readonly positionTag: string
  /** TRUE when the actuator is at, or effectively at, its extended end stop. */
  readonly extendedSensorTag: string
  /** TRUE when it is at, or effectively at, its retracted end stop. */
  readonly retractedSensorTag: string
}

/**
 * A lightly damped second-order profile: fast to move, damped at the end stop.
 * The natural frequency comes from the declared travel time (about 4.4 time
 * constants to reach the sensor), the damping ratio is fixed at 0.6.
 */
export function profileFor(travelMs: number) {
  const seconds = Math.max(travelMs, 50) / 1000
  const omega = 4.4 / seconds
  const zeta = 0.6
  return { stiffness: omega * omega, damping: 2 * zeta * omega, maxVelocity: omega * 0.9 }
}

/** Position at which a seat sensor is allowed to claim the end stop. */
export const SEAT = 0.98

export function createTwoPosition(config: TwoPositionConfig): Mechanism {
  // A slow valve is the same valve with a longer stroke, so the fault changes
  // the profile and nothing else: same end stops, same seat sensors, same code.
  let profile = profileFor(config.travelMs)
  let position = 0
  let velocity = 0

  return {
    tags: [config.commandTag, config.positionTag, config.extendedSensorTag, config.retractedSensorTag],
    inject(faults: readonly PlantFault[]) {
      const slow = faults.find((fault) => fault.kind === 'slow-valve' && fault.tag === config.commandTag)
      profile = profileFor(config.travelMs * (slow !== undefined && slow.kind === 'slow-valve' ? slow.factor : 1))
    },
    reset() {
      position = 0
      velocity = 0
    },
    step(dtMs: number, io: MechanismIo) {
      const { stiffness, damping, maxVelocity } = profile
      const dt = dtMs / 1000
      const commanded = io.read(config.commandTag) === true ? 1 : 0
      const acceleration = stiffness * (commanded - position) - damping * velocity
      velocity += acceleration * dt
      if (velocity > maxVelocity) velocity = maxVelocity
      if (velocity < -maxVelocity) velocity = -maxVelocity
      position += velocity * dt
      // The end stop is where the velocity dies: clamping here is what keeps a
      // damped profile from ringing past 1 and reporting a seat it never had.
      if (position >= 1) {
        position = 1
        velocity = 0
      }
      if (position <= 0) {
        position = 0
        velocity = 0
      }
      io.write(config.positionTag, Math.round(position * 1e6) / 1e6)
      io.write(config.extendedSensorTag, position >= SEAT)
      io.write(config.retractedSensorTag, position <= 1 - SEAT)
    },
  }
}
