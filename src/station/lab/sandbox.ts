import { efemCell } from '../cells/efem'
import { lab8 } from './lab8'
import type { Lab } from './types'

/**
 * The Sandbox: the whole Cell with every Tag, the SCADA tab, the MES panel and
 * the fault table, and nothing graded.
 *
 * It is the same shape as a Lab with no Test Cases, so the editor, the Station
 * and the 3D Cell need no second path — and its starting Program is the one
 * Lab 8 finished with, so "experiment after the Labs" starts from a tool that
 * actually runs rather than from an empty editor.
 */
export const SANDBOX: Lab = {
  id: 'sandbox',
  number: 0,
  title: 'Sandbox',
  briefing: [
    'The whole Cell with nothing graded: every Tag, the SCADA tab, the MES panel and the plant faults. Nothing you do here counts towards a Lab.',
    'It starts from the Program Lab 8 ended on — the full bring-up, one wafer end to end. Load it, press Run and watch the tool work, then change it, break it, or start again from an empty editor.',
    'Faults are injected by hand from the plant-fault table below the editor. A fault belongs to the machine, not to your Program: the Program only ever finds out through Tags.',
    'Share a Program with the link button under the editor — the Program travels in the URL, and opening the link lands in the Sandbox with it loaded.',
  ],
  allowedTags: efemCell.tags.map((tag) => tag.name),
  mes: true,
  cell: efemCell,
  starting: lab8.reference,
  reference: lab8.reference,
  cases: [],
}
