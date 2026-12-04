import type { Mechanism, MechanismIo } from './types'

export interface PneumaticDoorConfig {
  readonly id: string
  readonly travelMs: number
  readonly commandTag: string
  readonly positionTag: string
  readonly openSensorTag: string
  readonly closedSensorTag: string
}

export const defaultPneumaticDoor: Omit<PneumaticDoorConfig, 'id' | 'travelMs'> = {
  commandTag: 'DoorOpenCmd',
  positionTag: 'DoorPosition',
  openSensorTag: 'DoorOpenSensor',
  closedSensorTag: 'DoorClosedSensor',
}

/**
 * A lightly damped second-order profile: fast to move, damped at the end stop.
 * The natural frequency comes from the declared travel time (about 4.4 time
 * constants to reach the sensor), the damping ratio is fixed at 0.6.
 */
function profileFor(travelMs: number) {
  const seconds = Math.max(travelMs, 50) / 1000
  const omega = 4.4 / seconds
  const zeta = 0.6
  return { stiffness: omega * omega, damping: 2 * zeta * omega, maxVelocity: omega * 0.9 }
}

export function createPneumaticDoor(config: PneumaticDoorConfig): Mechanism {
  const { stiffness, damping, maxVelocity } = profileFor(config.travelMs)
  let position = 0
  let velocity = 0

  return {
    reset() {
      position = 0
      velocity = 0
    },
    step(dtMs: number, io: MechanismIo) {
      const dt = dtMs / 1000
      const commanded = io.read(config.commandTag) === true ? 1 : 0
      const acceleration = stiffness * (commanded - position) - damping * velocity
      velocity += acceleration * dt
      if (velocity > maxVelocity) velocity = maxVelocity
      if (velocity < -maxVelocity) velocity = -maxVelocity
      position += velocity * dt
      if (position >= 1) {
        position = 1
        velocity = 0
      }
      if (position <= 0) {
        position = 0
        velocity = 0
      }
      io.write(config.positionTag, Math.round(position * 1e6) / 1e6)
      io.write(config.openSensorTag, position >= 0.98)
      io.write(config.closedSensorTag, position <= 0.02)
    },
  }
}
