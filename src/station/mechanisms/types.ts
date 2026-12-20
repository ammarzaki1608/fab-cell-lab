import type { TagValue } from '../types'

export interface MechanismIo {
  read(name: string): TagValue | undefined
  write(name: string, value: TagValue): void
}

/**
 * A fault of the PLANT — the machine, not the Program. Injected by a Test Case
 * or an operator, never written by control logic: a Program that could declare
 * its own sensor healthy would have nothing left to prove.
 *
 * Every fault names the Tag it acts on, because a Tag is the only thing the
 * whole simulator agrees on:
 *
 * - `stuck-sensor` — that sensor lies. The mechanism keeps moving; the switch
 *   simply reports `value` for as long as the fault is in force.
 * - `slow-valve` — the valve told by that command Tag takes `factor` times as
 *   long to travel. Not a valve that fails: one that is late, which is the
 *   fault a watchdog catches and a Program without one never notices.
 * - `vacuum-leak` — the chamber whose gauge is that Tag admits `sccm` of gas
 *   that nobody asked for, so the pump has an equilibrium it cannot beat.
 */
export type PlantFault =
  | { readonly kind: 'stuck-sensor'; readonly tag: string; readonly value: TagValue }
  | { readonly kind: 'slow-valve'; readonly tag: string; readonly factor: number }
  | { readonly kind: 'vacuum-leak'; readonly tag: string; readonly sccm: number }

export interface Mechanism {
  reset(): void
  step(dtMs: number, io: MechanismIo): void
  /**
   * The Tags this mechanism owns. The Station uses them to route an injected
   * fault to the mechanism it is about, and to refuse one nobody owns.
   */
  readonly tags?: readonly string[]
  /**
   * The faults in force that name one of this mechanism's Tags. Called whenever
   * the set changes, not every step: a Mechanism does not poll for faults.
   */
  inject?(faults: readonly PlantFault[]): void
}

export interface MechanismConfig {
  readonly kind: string
  readonly id: string
  readonly [key: string]: unknown
}
