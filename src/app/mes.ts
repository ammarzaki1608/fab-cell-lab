import type { TagDecl, TagSnapshotValue } from '../station'

/**
 * What the MES knows.
 *
 * The panel is a host, not a second PLC: it writes requests and it reads what the
 * tool reports. Everything here is therefore derived from Tag values alone — no
 * Station, no mechanisms, no field signals other than the ones a host can see in
 * the Tag Table. That constraint is the lesson of Lab 5, so it is enforced by the
 * shape of this module rather than by a comment.
 */

export type StateTone = 'productive' | 'standby' | 'down' | 'engineering' | 'nonscheduled'

export interface MesReadout {
  /** The reported state, named. 'Unknown' when the value is outside the enum. */
  readonly stateName: string
  readonly stateValue: number
  readonly tone: StateTone
  /** The recipe the tool says is loaded, and the setpoints it came with. */
  readonly loadedRecipe: number
  readonly processTimeMs: number
  readonly waferTarget: number
  readonly lotActive: boolean
  readonly lotsDone: number
  /** The Program's own answer to "may a lot start?" — a Tag, so it is visible. */
  readonly permissive: boolean
  /**
   * Why a lot cannot start, in the host's words, from the Tags a host can read.
   * Empty when nothing is in the way.
   */
  readonly blocking: readonly string[]
}

const TONES: Readonly<Record<string, StateTone>> = {
  productive: 'productive',
  standby: 'standby',
  unscheduleddowntime: 'down',
  scheduleddowntime: 'down',
  engineering: 'engineering',
  nonscheduled: 'nonscheduled',
}

const NUMBER = (values: Record<string, TagSnapshotValue>, name: string, fallback = 0): number => {
  const value = values[name]
  return typeof value === 'number' ? value : fallback
}

const FLAG = (values: Record<string, TagSnapshotValue>, name: string, fallback = false): boolean => {
  const value = values[name]
  return typeof value === 'boolean' ? value : fallback
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/**
 * Read the host's view of the tool. `null` when this Cell has no E10 state at all,
 * which is every Lab before 5: the panel belongs to a tool, not to a page.
 */
export function readMes(tags: readonly TagDecl[], values: Record<string, TagSnapshotValue>): MesReadout | null {
  const stateTag = tags.find((tag) => tag.name === 'E10State')
  if (!stateTag) return null

  const members = stateTag.enum ?? []
  const stateValue = Math.round(NUMBER(values, 'E10State'))
  const stateName = members[stateValue] ?? 'Unknown'
  const tone = TONES[stateName.toLowerCase()] ?? 'nonscheduled'

  const loadedRecipe = Math.round(NUMBER(values, 'RecipeLoaded', 1))
  const processTimeMs = NUMBER(values, 'ProcessTime')
  const waferTarget = Math.round(NUMBER(values, 'WaferTarget'))
  const wafers = Math.round(NUMBER(values, 'WaferCount'))
  const lotActive = FLAG(values, 'LotActive')
  const lotsDone = Math.round(NUMBER(values, 'LotsDone'))
  const permissive = FLAG(values, 'StartPermissive')

  // The same conditions the Program should be checking, named the way a host
  // would raise them. If this list is empty and the tool still will not start,
  // the Program's permissive is stricter than the machine's — worth knowing.
  const blocking: string[] = []
  if (!FLAG(values, 'HostCarrierIn', false)) blocking.push('no carrier-in command for this carrier')
  if (!FLAG(values, 'CarrierReady', false)) blocking.push('the carrier is not ready (not mapped, or cross-slotted)')
  if (waferTarget > 0 && wafers < waferTarget) {
    blocking.push(`the carrier holds ${wafers} wafers and recipe ${loadedRecipe} wants ${waferTarget}`)
  }
  if (FLAG(values, 'ES', false)) blocking.push('the E-stop is latched')
  if (FLAG(values, 'SequenceFault', false)) blocking.push('the port sequence is faulted')

  return {
    stateName,
    stateValue,
    tone,
    loadedRecipe,
    processTimeMs,
    waferTarget,
    lotActive,
    lotsDone,
    permissive,
    blocking,
  }
}

/** What a state means, for the panel's tooltip: E10 in one line each. */
export const E10_MEANING: Readonly<Record<string, string>> = {
  NonScheduled: 'Not scheduled to run: no shift, no lot, no plan.',
  UnscheduledDowntime: 'Down and it was not planned. Counts against availability.',
  ScheduledDowntime: 'Down on purpose: maintenance, a setup, an engineering change.',
  Engineering: 'Running for engineering, not for product.',
  Standby: 'Ready and willing, with nothing to do.',
  Productive: 'Making wafers. The only state the fab is paid for.',
}

/** The setpoints a recipe downloads, as the panel shows them. */
export const recipeSummary = (readout: MesReadout): readonly { readonly label: string; readonly value: string }[] => [
  { label: 'Process time', value: seconds(readout.processTimeMs) },
  { label: 'Wafers expected', value: String(readout.waferTarget) },
]
