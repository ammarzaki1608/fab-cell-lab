import { lab1 } from './lab1'
import type { Lab } from './types'

/** Labs in teaching order. Board order is the curriculum, not a menu. */
export const LABS: readonly Lab[] = [lab1]

export function findLab(id: string): Lab | undefined {
  return LABS.find((lab) => lab.id === id)
}

export { lab1 }
export { gradeLab, failingSteps } from './grade'
export type {
  Expectation,
  Lab,
  LabCase,
  LabCaseResult,
  LabFailure,
  LabGrade,
  LabStep,
} from './types'
