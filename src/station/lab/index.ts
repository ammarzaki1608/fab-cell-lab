import { lab1 } from './lab1'
import { lab2 } from './lab2'
import { lab3 } from './lab3'
import { lab4 } from './lab4'
import { lab5 } from './lab5'
import { lab6 } from './lab6'
import { lab7 } from './lab7'
import { lab8 } from './lab8'
import { SANDBOX } from './sandbox'
import type { Lab } from './types'

/** Labs in teaching order. Board order is the curriculum, not a menu. */
export const LABS: readonly Lab[] = [lab1, lab2, lab3, lab4, lab5, lab6, lab7, lab8]

/** Everything the learner can open: the Labs, then the Sandbox after them. */
export const PROGRAMS: readonly Lab[] = [...LABS, SANDBOX]

export function findLab(id: string): Lab | undefined {
  return PROGRAMS.find((lab) => lab.id === id)
}

/** How a Lab names itself: numbered in the curriculum, or the Sandbox by name. */
export const labLabel = (lab: Lab): string => (lab.cases.length === 0 ? lab.title : `Lab ${lab.number} · ${lab.title}`)

export { lab1, lab2, lab3, lab4, lab5, lab6, lab7, lab8, SANDBOX }
export { gradeLab, failingSteps } from './grade'
export type {
  Expectation,
  Lab,
  LabCase,
  LabCaseResult,
  LabFailure,
  LabGrade,
  LabLadder,
  LabStep,
} from './types'
