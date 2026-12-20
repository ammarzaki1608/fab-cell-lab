import type { PlantFault } from '../station'

/**
 * The plant-fault table the operator injects from.
 *
 * Each entry is a fault of the MACHINE, named by the Tag it is about, exactly as
 * a Test Case writes one — no new kind of fault exists for the panel. The
 * catalogue is kept short on purpose: these are the faults the Mechanisms
 * actually implement (`src/app/faults.test.ts` proves each one does something),
 * not a menu of everything the type system would allow.
 */
export interface PlantFaultChoice {
  readonly id: string
  readonly label: string
  /** What the machine does, in the operator's words — not what the Tag should read. */
  readonly note: string
  readonly fault: PlantFault
}

export const PLANT_FAULTS: readonly PlantFaultChoice[] = [
  {
    id: 'dock-switch-stuck',
    label: 'Dock switch never closes',
    note: 'DockInSensor reads FALSE however far the plate travels.',
    fault: { kind: 'stuck-sensor', tag: 'DockInSensor', value: false },
  },
  {
    id: 'clamp-switch-stuck',
    label: 'Clamp switch never closes',
    note: 'ClampClosedSensor reads FALSE: the clamp grips and the switch does not know.',
    fault: { kind: 'stuck-sensor', tag: 'ClampClosedSensor', value: false },
  },
  {
    id: 'vacuum-switch-stuck-on',
    label: 'Vacuum switch stuck on',
    note: 'VacuumOk reads TRUE whether or not the gripper holds a wafer.',
    fault: { kind: 'stuck-sensor', tag: 'VacuumOk', value: true },
  },
  {
    id: 'slit-valve-slow',
    label: 'Slit valve 8× slow',
    note: 'The gate still opens and closes — over 4 s instead of 500 ms.',
    fault: { kind: 'slow-valve', tag: 'SlitValveCmd', factor: 8 },
  },
  {
    id: 'door-slow',
    label: 'Load-port door 4× slow',
    note: 'The door takes 3.2 s to travel its 800 ms stroke.',
    fault: { kind: 'slow-valve', tag: 'DoorOpenCmd', factor: 4 },
  },
  {
    id: 'chamber-leak',
    label: 'Chamber leak, 650 sccm',
    note: 'Gas the 40 L/s pump cannot keep up with: the chamber stops pumping down.',
    fault: { kind: 'vacuum-leak', tag: 'PressureRaw', sccm: 650 },
  },
]

/** The repair is the Tag: one fault per Tag at most, so a Tag is a fault's name. */
export const isFaultActive = (injections: readonly PlantFault[], fault: PlantFault): boolean =>
  injections.some((active) => active.tag === fault.tag)
