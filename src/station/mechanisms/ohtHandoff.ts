import type { Mechanism, MechanismIo } from './types'

export interface OhtHandoffConfig {
  readonly id: string
  /** Rail travel from the origin to over the port. */
  readonly travelMs: number
  readonly hoistMs: number
  /** How long the active side waits for the passive side before giving up. */
  readonly handoffTimeoutMs: number
  /**
   * How long COMPT is held after the transfer, at minimum. A Program samples the
   * Tag table once per Scan, so a signal that rises and falls inside one Scan
   * is invisible to it — real equipment stretches completion pulses for exactly
   * this reason.
   */
  readonly completeHoldMs: number
}

/** Phases, as published in the `OhtPhase` status word. */
export const OhtPhase = {
  Idle: 0,
  Arriving: 1,
  Ready: 2,
  Transferring: 3,
  Complete: 4,
  Raising: 5,
  Leaving: 6,
  Aborting: 7,
} as const
export type OhtPhaseValue = (typeof OhtPhase)[keyof typeof OhtPhase]

export const OHT_TAGS = {
  // Passive side: the learner's Program owns these.
  loadRequest: 'L_REQ',
  unloadRequest: 'U_REQ',
  ready: 'READY',
  hoistAvailable: 'HO_AVBL',
  // Active side: this mechanism owns these.
  valid: 'VALID',
  carrierOnVehicle: 'CS_0',
  transferRequest: 'TR_REQ',
  busy: 'BUSY',
  complete: 'COMPT',
  // Safety, driven by the Cell.
  emergencyStop: 'ES',
  // Sensors and visible state.
  carrierPresent: 'CarrierPresent',
  vehiclePosition: 'VehiclePosition',
  hoistPosition: 'HoistPosition',
  hoistDown: 'HoistDownSensor',
  hoistUp: 'HoistUpSensor',
  phase: 'OhtPhase',
  timeout: 'HandoffTimeout',
} as const

/** Smoothstep: zero velocity at both ends, so the rail move starts and stops cleanly. */
export function sCurve(fraction: number): number {
  const t = Math.min(Math.max(fraction, 0), 1)
  return t * t * (3 - 2 * t)
}

type Intent = 'load' | 'unload'

interface State {
  phase: OhtPhaseValue
  elapsedMs: number
  waitMs: number
  intent: Intent | null
  vehicleP: number
  hoistP: number
  raiseFrom: number
  carrierOnVehicle: boolean
  carrierOnPort: boolean
  timedOut: boolean
}

const zero = (): State => ({
  phase: OhtPhase.Idle,
  elapsedMs: 0,
  waitMs: 0,
  intent: null,
  vehicleP: 0,
  hoistP: 0,
  raiseFrom: 1,
  carrierOnVehicle: false,
  carrierOnPort: false,
  timedOut: false,
})

/**
 * The active side of a simplified E84 handoff, plus the OHT vehicle and hoist.
 *
 * The Cell plays the AMHS: it dispatches a vehicle when the port asks for
 * service, asserts VALID and TR_REQ, and transfers the carrier only when the
 * passive side has asserted the request *and* its permissives. The learner
 * writes the passive side, and discovers that waving the request bits at the
 * equipment is not a handshake.
 *
 * This is a teaching subset of SEMI E84, not compliant: five signals each way,
 * one carrier, no hoist-docking interlocks, no communication timeout on the
 * passive side's own clock.
 */
export function createOhtHandoff(config: OhtHandoffConfig): Mechanism {
  let state = zero()

  const read = (io: MechanismIo, name: string) => io.read(name) === true

  const write = (io: MechanismIo) => {
    io.write(OHT_TAGS.valid, state.phase === OhtPhase.Ready || state.phase === OhtPhase.Transferring || state.phase === OhtPhase.Complete)
    io.write(OHT_TAGS.carrierOnVehicle, state.carrierOnVehicle)
    io.write(OHT_TAGS.transferRequest, state.phase === OhtPhase.Ready || state.phase === OhtPhase.Transferring || state.phase === OhtPhase.Complete)
    io.write(OHT_TAGS.busy, state.phase === OhtPhase.Transferring)
    io.write(OHT_TAGS.complete, state.phase === OhtPhase.Complete)
    io.write(OHT_TAGS.carrierPresent, state.carrierOnPort)
    io.write(OHT_TAGS.vehiclePosition, round(state.vehicleP))
    io.write(OHT_TAGS.hoistPosition, round(state.hoistP))
    io.write(OHT_TAGS.hoistDown, state.hoistP >= 0.98)
    io.write(OHT_TAGS.hoistUp, state.hoistP <= 0.02)
    io.write(OHT_TAGS.phase, state.phase)
    io.write(OHT_TAGS.timeout, state.timedOut)
  }

  const beginRaise = () => {
    state.raiseFrom = state.hoistP
    state.phase = OhtPhase.Raising
    state.elapsedMs = 0
  }

  /** Abort the handshake and take the machine out of the way, whatever is left. */
  const abort = (timedOut: boolean) => {
    state.timedOut = state.timedOut || timedOut
    state.phase = OhtPhase.Aborting
    state.elapsedMs = 0
  }

  return {
    tags: [
      OHT_TAGS.valid,
      OHT_TAGS.carrierOnVehicle,
      OHT_TAGS.transferRequest,
      OHT_TAGS.busy,
      OHT_TAGS.complete,
      OHT_TAGS.carrierPresent,
      OHT_TAGS.vehiclePosition,
      OHT_TAGS.hoistPosition,
      OHT_TAGS.hoistDown,
      OHT_TAGS.hoistUp,
      OHT_TAGS.phase,
      OHT_TAGS.timeout,
    ],
    reset() {
      state = zero()
    },
    step(dtMs: number, io: MechanismIo) {
      const es = read(io, OHT_TAGS.emergencyStop)

      // Emergency stop: the active side drops the handshake and everything
      // physically stops where it is. Nothing moves again until ES clears.
      if (es) {
        if (state.phase !== OhtPhase.Idle && state.phase !== OhtPhase.Aborting) abort(false)
        write(io)
        return
      }

      switch (state.phase) {
        case OhtPhase.Idle: {
          // A request is what summons the vehicle: L_REQ means "bring me a
          // carrier", U_REQ means "take this one away".
          if (state.timedOut) state.timedOut = false
          if (read(io, OHT_TAGS.loadRequest) || read(io, OHT_TAGS.unloadRequest)) {
            state.intent = read(io, OHT_TAGS.loadRequest) ? 'load' : 'unload'
            state.phase = OhtPhase.Arriving
            state.elapsedMs = 0
            state.waitMs = 0
            state.carrierOnVehicle = state.intent === 'load'
          }
          break
        }
        case OhtPhase.Arriving: {
          state.elapsedMs += dtMs
          state.vehicleP = sCurve(state.elapsedMs / config.travelMs)
          if (state.elapsedMs >= config.travelMs) {
            state.vehicleP = 1
            state.phase = OhtPhase.Ready
            state.elapsedMs = 0
          }
          break
        }
        case OhtPhase.Ready: {
          state.waitMs += dtMs
          const request = state.intent === 'load' ? read(io, OHT_TAGS.loadRequest) : read(io, OHT_TAGS.unloadRequest)
          if (request && read(io, OHT_TAGS.ready) && read(io, OHT_TAGS.hoistAvailable)) {
            state.phase = OhtPhase.Transferring
            state.elapsedMs = 0
          } else if (state.waitMs >= config.handoffTimeoutMs) {
            // The passive side asked for the carrier but never made itself
            // ready: the AMHS gives up rather than hanging over the port.
            abort(true)
          }
          break
        }
        case OhtPhase.Transferring: {
          state.elapsedMs += dtMs
          state.hoistP = sCurve(state.elapsedMs / config.hoistMs)
          if (state.elapsedMs >= config.hoistMs) {
            state.hoistP = 1
            if (state.intent === 'load' && state.carrierOnVehicle) {
              state.carrierOnVehicle = false
              state.carrierOnPort = true
            } else if (state.intent === 'unload' && state.carrierOnPort) {
              state.carrierOnPort = false
              state.carrierOnVehicle = true
            }
            state.phase = OhtPhase.Complete
            state.elapsedMs = 0
            state.waitMs = 0
          }
          break
        }
        case OhtPhase.Complete: {
          // COMPT stays up until the passive side drops its request: that
          // falling edge is the handshake's last beat. It is also held for at
          // least one Scan, so a Program polling at the Scan period can see it.
          state.elapsedMs += dtMs
          const settled = !read(io, OHT_TAGS.loadRequest) && !read(io, OHT_TAGS.unloadRequest)
          if (settled && state.elapsedMs >= config.completeHoldMs) {
            beginRaise()
          } else if (state.elapsedMs >= config.handoffTimeoutMs) {
            abort(true)
          }
          break
        }
        case OhtPhase.Raising: {
          state.elapsedMs += dtMs
          state.hoistP = state.raiseFrom * (1 - sCurve(state.elapsedMs / config.hoistMs))
          if (state.elapsedMs >= config.hoistMs) {
            state.hoistP = 0
            state.phase = OhtPhase.Leaving
            state.elapsedMs = 0
          }
          break
        }
        case OhtPhase.Leaving: {
          state.elapsedMs += dtMs
          state.vehicleP = 1 - sCurve(state.elapsedMs / config.travelMs)
          if (state.elapsedMs >= config.travelMs) {
            state.vehicleP = 0
            state.phase = OhtPhase.Idle
            state.elapsedMs = 0
            state.intent = null
            state.carrierOnVehicle = false
          }
          break
        }
        case OhtPhase.Aborting: {
          // Raise the hoist from wherever it stopped, then leave.
          beginRaise()
          break
        }
      }

      write(io)
    },
  }
}

const round = (value: number): number => Math.round(value * 1e6) / 1e6
