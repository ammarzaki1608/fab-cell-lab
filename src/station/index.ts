export { compileProgram, createStation, type Station } from './station'
export type {
  CellConfig,
  Diagnostic,
  LoadResult,
  ScanSnapshot,
  ScalarType,
  StationFault,
  TagDecl,
  TagDirection,
  TagSnapshotValue,
  TagType,
  TagValue,
} from './types'
export { loadPortDoorCell } from './cells/loadPortDoor'
export { LABS, findLab, lab1, gradeLab, failingSteps } from './lab'
export type { Expectation, Lab, LabCase, LabCaseResult, LabFailure, LabGrade, LabStep } from './lab'
