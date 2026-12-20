import type { Mechanism, MechanismIo, PlantFault } from './types'

/**
 * The pumped chamber: gas in, a pump out, and a throttle valve between them.
 *
 * The model is the one a vacuum engineer would write on a napkin:
 *
 *     dp/dt = (Q_gas − S_eff · (p − p_base)) / V
 *
 * A first-order plant. `Q_gas` is what the process gas valve lets in, `S_eff` is
 * how fast the pump can remove it, and `V` is the volume that has to be emptied.
 * With no gas the chamber pumps down towards `p_base` along an exponential; with
 * gas flowing it settles at `p_base + Q_gas / S_eff`, which is the pressure the
 * throttle exists to hold.
 *
 * Two details make it behave like a machine rather than a formula:
 *
 * - **The throttle is in series with the pump**, so the pump's own speed sets the
 *   ceiling. A quarter-open gate gives a quarter of the conductance, and the
 *   pressure rises as its square — the curve is in every pump manual, and it is
 *   why a throttle is only useful over the top of its travel.
 * - **The valve lags.** A servo throttle takes a moment to get where it is told,
 *   and that lag is the reason a loop tuned by arithmetic hunts instead of
 *   settling. A plant fast enough to ignore the actuator would make the tuning
 *   exercise a formality.
 *
 * Sim Time is real seconds here. The chamber is deliberately small and the pump
 * deliberately slow so that a pumpdown fits in a Lab rather than in an afternoon;
 * the constants are a scaled-down tool, and the doc says so.
 */
export interface VacuumConfig {
  readonly id: string
  /** Litres. A single-wafer etch chamber, roughly. */
  readonly volumeLitres: number
  /** Pumping speed at the chamber, litres per second, with the gate wide open. */
  readonly pumpSpeedLps: number
  /** The lowest pressure the pump reaches: the sum of leak and backstreaming. */
  readonly basePressureMbar: number
  /** Gas the open valve admits, in sccm. */
  readonly gasSccm: number
  /** mbar·L/s per sccm. 1 sccm is 0.0127 mbar·L/s at 0 °C. */
  readonly sccmToMbarLitres: number
  /** How long the pump takes to come up to speed. */
  readonly pumpSpinUpMs: number
  /** How long the gas valve takes to reach its flow. */
  readonly gasRampMs: number
  /** First-order lag of the throttle actuator. */
  readonly throttleLagMs: number
  /** The gauge's own damping. A real capacitance manometer is filtered, and the
      filter is phase lag the loop has to live with. */
  readonly filterMs: number
  /** Pressure the chamber is left at when the Station is built or reset, mbar. */
  readonly startPressureMbar: number
  /** Full-scale reading of the gauge, mbar. */
  readonly gaugeSpanMbar: number
  /** Counts at full scale: the 4–20 mA input, 0–27648 as a Siemens card scales it. */
  readonly gaugeCounts: number
  /**
   * Counts the card reads at 4 mA. A 4–20 mA loop is *live zero*: the transmitter
   * idles at 4 mA, not 0, so the card's zero pressure is not its zero count, and
   * a broken wire reads 0 counts — below the live zero, which is how a Program
   * tells "no pressure" from "no transmitter".
   */
  readonly gaugeLiveZero: number
  readonly pressureTag: string
  readonly rawTag: string
  readonly pumpCommandTag: string
  readonly pumpSpeedTag: string
  readonly pumpReadyTag: string
  /** A pump that has tripped stops pumping, whatever the Program still asks for. */
  readonly pumpFaultTag: string
  readonly gasCommandTag: string
  readonly gasFlowTag: string
  readonly throttleCommandTag: string
  readonly throttlePositionTag: string
}

export const VACUUM_DEFAULTS = {
  volumeLitres: 40,
  pumpSpeedLps: 40,
  basePressureMbar: 0.001,
  gasSccm: 300,
  sccmToMbarLitres: 0.0127,
  pumpSpinUpMs: 600,
  gasRampMs: 1500,
  throttleLagMs: 300,
  filterMs: 250,
  startPressureMbar: 6,
  gaugeSpanMbar: 10,
  gaugeCounts: 27648,
  gaugeLiveZero: 5530,
} as const

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** Move a 0..1 fraction towards a target over `ms` of travel. */
const ramp = (current: number, target: number, dtMs: number, ms: number): number => {
  if (ms <= 0) return target
  const delta = dtMs / ms
  return current + clamp(target - current, -delta, delta)
}

export function createVacuum(config: VacuumConfig): Mechanism {
  /**
   * A leak is a gas load the Program did not ask for, in sccm, on top of the
   * process gas. It enters the same equation in the same way, which is why an
   * injected leak is indistinguishable from a real one until the pumpdown
   * stops short: the pump finds an equilibrium it cannot beat.
   */
  let leakSccm = 0
  let pressure = config.startPressureMbar
  /** What the gauge reports: the chamber, through its filter. */
  let indicated = config.startPressureMbar
  let pumpSpeed = 0
  let gasFlow = 0
  let throttle = 0

  const pumpConductance = (): number => {
    // An almost shut gate chokes the pump: conductance falls with the square of
    // the valve's travel, which is why the useful range of a throttle is the top
    // half of its stroke.
    const gate = throttle * throttle
    return pumpSpeed * config.pumpSpeedLps * gate
  }

  const publish = (io: MechanismIo): void => {
    io.write(config.pressureTag, indicated)
    // Live zero: 4 mA is 0 mbar, not 0 counts.
    const counts =
      config.gaugeLiveZero +
      (indicated / config.gaugeSpanMbar) * (config.gaugeCounts - config.gaugeLiveZero)
    io.write(config.rawTag, Math.round(counts))
    io.write(config.pumpSpeedTag, Math.round(pumpSpeed * 1e3) / 1e3)
    io.write(config.pumpReadyTag, pumpSpeed >= 0.95)
    io.write(config.gasFlowTag, Math.round(gasFlow * config.gasSccm * 1e3) / 1e3)
    io.write(config.throttlePositionTag, Math.round(throttle * 100 * 1e3) / 1e3)
  }

  return {
    tags: [
      config.pressureTag,
      config.rawTag,
      config.pumpCommandTag,
      config.pumpSpeedTag,
      config.pumpReadyTag,
      config.pumpFaultTag,
      config.gasCommandTag,
      config.gasFlowTag,
      config.throttleCommandTag,
      config.throttlePositionTag,
    ],
    inject(faults: readonly PlantFault[]) {
      const leak = faults.find((fault) => fault.kind === 'vacuum-leak' && fault.tag === config.rawTag)
      leakSccm = leak !== undefined && leak.kind === 'vacuum-leak' ? leak.sccm : 0
    },
    reset() {
      pressure = config.startPressureMbar
      indicated = config.startPressureMbar
      pumpSpeed = 0
      gasFlow = 0
      throttle = 0
    },

    step(dtMs: number, io: MechanismIo): void {
      const seconds = dtMs / 1000

      // A faulted pump runs down and stays down: the command no longer matters,
      // which is why the gas has to close rather than the Program wishing harder.
      const pumping = io.read(config.pumpFaultTag) === true ? 0 : io.read(config.pumpCommandTag) === true ? 1 : 0
      pumpSpeed = ramp(pumpSpeed, pumping, dtMs, config.pumpSpinUpMs)
      gasFlow = ramp(gasFlow, io.read(config.gasCommandTag) === true ? 1 : 0, dtMs, config.gasRampMs)

      const commanded = io.read(config.throttleCommandTag)
      const target = clamp(typeof commanded === 'number' ? commanded / 100 : 0, 0, 1)
      // First-order lag, integrated exactly: the actuator does not care how long
      // a Scan is, only how much time it got.
      const alpha = config.throttleLagMs <= 0 ? 1 : 1 - Math.exp(-dtMs / config.throttleLagMs)
      throttle += (target - throttle) * alpha
      throttle = clamp(throttle, 0, 1)

      const gasLoad = (gasFlow * config.gasSccm + leakSccm) * config.sccmToMbarLitres
      const removed = pumpConductance() * Math.max(0, pressure - config.basePressureMbar)
      pressure += ((gasLoad - removed) / config.volumeLitres) * seconds
      // A pump cannot pull past its own base pressure, and gas cannot make a
      // negative one: the floor is the model's, not a cosmetic clamp.
      if (pressure < config.basePressureMbar) pressure = config.basePressureMbar

      const filter = config.filterMs <= 0 ? 1 : 1 - Math.exp(-dtMs / config.filterMs)
      indicated += (pressure - indicated) * filter

      publish(io)
    },
  }
}
