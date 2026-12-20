import { createStation, type Station } from '../station'
import type { TagSnapshotValue } from '../types'
import type { Expectation, Lab, LabCase, LabCaseResult, LabFailure, LabGrade, LabStep } from './types'

const render = (value: TagSnapshotValue): string => {
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3)
  return `[${[...value].join(', ')}]`
}

const same = (left: TagSnapshotValue, right: TagSnapshotValue): boolean => {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index])
  }
  return left === right
}

/**
 * The value a check is about: a whole Tag, or one element of an array Tag
 * addressed in the IEC numbering the Tag declares (1..25 for a FOUP map).
 */
function readExpected(
  lab: Lab,
  station: Station,
  expect: Extract<Expectation, { kind: 'equals' }>,
): TagSnapshotValue {
  const value = station.read(expect.tag)
  if (expect.index === undefined) return value
  if (!Array.isArray(value)) return value
  const decl = lab.cell.tags.find((tag) => tag.name === expect.tag)
  const from = decl?.arrayFrom ?? 0
  return value[expect.index - from] ?? false
}

/**
 * Run one Test Case against a fresh Station. A fresh Station per Case is what
 * makes a result reproducible: no Case can pass because an earlier one left a
 * timer half way through.
 */
function runCase(lab: Lab, source: string, testCase: LabCase): LabCaseResult {
  // The Case's own carrier, not the Lab's default one: an empty FOUP and a full
  // one must be able to fail and pass the same Program in different ways.
  const station: Station = createStation(lab.cell)
  station.useFoup(testCase.foup ?? null)
  const loaded = station.load(source)
  if (!loaded.ok) {
    return { id: testCase.id, title: testCase.title, passed: false, scans: 0, failure: null }
  }

  const scanPeriod = lab.cell.scanPeriodMs

  const fail = (expect: Expectation, actual: TagSnapshotValue, message: string): LabFailure => ({
    caseId: testCase.id,
    scan: station.scanCount(),
    simTimeMs: station.simTimeMs(),
    tag: 'index' in expect && expect.index !== undefined ? `${expect.tag}[${expect.index}]` : expect.tag,
    expected: render('value' in expect ? expect.value : expect.limit),
    actual: render(actual),
    message,
  })

  /**
   * A Program that cannot finish a Scan is not a Test Case failure — it is a
   * fault, and the fault message is the only thing worth telling the learner. It
   * is checked after every window, not only between steps: a Program that faults
   * *inside* a "becomes" window would otherwise be reported as "it never
   * happened", which hides the line number that caused it.
   */
  const faultResult = (): LabCaseResult | null => {
    const fault = station.fault()
    if (!fault) return null
    return {
      id: testCase.id,
      title: testCase.title,
      passed: false,
      scans: station.scanCount(),
      failure: {
        caseId: testCase.id,
        scan: station.scanCount(),
        simTimeMs: station.simTimeMs(),
        tag: '—',
        expected: 'a Program that finishes each Scan',
        actual: `a fault at line ${fault.line ?? '?'}`,
        message: fault.message,
      },
    }
  }

  /** Advance one Scan at a time, so a failure reports the Scan it happened on. */
  const advanceScans = (scans: number): void => {
    for (let index = 0; index < scans; index += 1) {
      if (station.fault()) return
      station.step(1)
    }
  }

  for (const step of testCase.steps) {
    if (station.fault()) {
      return {
        id: testCase.id,
        title: testCase.title,
        passed: false,
        scans: station.scanCount(),
        failure: {
          caseId: testCase.id,
          scan: station.scanCount(),
          simTimeMs: station.simTimeMs(),
          tag: '—',
          expected: 'a Program that finishes each Scan',
          actual: `a fault at line ${station.fault()?.line ?? '?'}`,
          message: station.fault()?.message ?? 'The Program faulted.',
        },
      }
    }

    switch (step.kind) {
      case 'set': {
        // A Case describes the FIELD, not the Program. A field condition is
        // forced, because a Mechanism writes its own sensors every substep and
        // would otherwise overwrite the step within a millisecond — a Case that
        // says "the port door is open" must actually stay open.
        station.force(step.tag, step.value)
        // One Scan latches the new field signal, exactly as on real hardware.
        advanceScans(1)
        continue
      }

      case 'foup': {
        station.useFoup(step.content)
        continue
      }

      case 'inject': {
        // A plant fault, not a Program mistake: it applies from the next
        // substep and stays until the Case repairs it.
        station.inject(step.fault)
        continue
      }

      case 'repair': {
        station.repair(step.tag)
        continue
      }

      case 'advance': {
        advanceScans(Math.max(1, Math.round(step.ms / scanPeriod)))
        continue
      }

      case 'when': {
        const scans = Math.max(1, Math.round(step.timeoutMs / scanPeriod))
        let reached = false
        for (let index = 0; index < scans; index += 1) {
          if (same(station.read(step.tag), step.value)) {
            reached = true
            break
          }
          station.step(1)
        }
        if (!reached && same(station.read(step.tag), step.value)) reached = true
        const faulted = faultResult()
        if (faulted) return faulted
        if (!reached) {
          return {
            id: testCase.id,
            title: testCase.title,
            passed: false,
            scans: station.scanCount(),
            failure: {
              caseId: testCase.id,
              scan: station.scanCount(),
              simTimeMs: station.simTimeMs(),
              tag: step.tag,
              expected: render(step.value),
              actual: render(station.read(step.tag)),
              message: `${step.note ?? `waiting for ${step.tag}`} — it never came within ${step.timeoutMs} ms`,
            },
          }
        }
        continue
      }

      case 'check': {
        const expect = step.expect

        if (expect.kind === 'equals') {
          const faulted = faultResult()
          if (faulted) return faulted
          const actual = readExpected(lab, station, expect)
          if (!same(actual, expect.value)) {
            return {
              id: testCase.id,
              title: testCase.title,
              passed: false,
              scans: station.scanCount(),
              failure: fail(expect, actual, step.label),
            }
          }
          continue
        }

        if (expect.kind === 'becomes') {
          const scans = Math.max(1, Math.round(expect.withinMs / scanPeriod))
          for (let index = 0; index < scans; index += 1) {
            if (same(station.read(expect.tag), expect.value)) break
            station.step(1)
          }
          const faulted = faultResult()
          if (faulted) return faulted
          const actual = station.read(expect.tag)
          if (!same(actual, expect.value)) {
            return {
              id: testCase.id,
              title: testCase.title,
              passed: false,
              scans: station.scanCount(),
              failure: fail(
                expect,
                actual,
                `${step.label} — it never happened within ${expect.withinMs} ms (${scans} Scans)`,
              ),
            }
          }
          continue
        }

        if (expect.kind === 'approaches') {
          const readNumber = (): number | null => {
            const value = station.read(expect.tag)
            return typeof value === 'number' ? value : null
          }
          const inBand = (value: number | null): boolean =>
            value !== null && Math.abs(value - expect.value) <= expect.tolerance

          const scans = Math.max(1, Math.round(expect.withinMs / scanPeriod))
          let arrivedAt: number | null = null
          let closest: number | null = null
          for (let index = 0; index < scans; index += 1) {
            const faulted = faultResult()
            if (faulted) return faulted
            const value = readNumber()
            if (value !== null && (closest === null || Math.abs(value - expect.value) < Math.abs(closest - expect.value))) {
              closest = value
            }
            if (inBand(value)) {
              arrivedAt = station.scanCount()
              break
            }
            station.step(1)
          }

          const faulted = faultResult()
          if (faulted) return faulted

          if (arrivedAt === null) {
            return {
              id: testCase.id,
              title: testCase.title,
              passed: false,
              scans: station.scanCount(),
              failure: {
                caseId: testCase.id,
                scan: station.scanCount(),
                simTimeMs: station.simTimeMs(),
                tag: expect.tag,
                expected: `${render(expect.value)} ± ${render(expect.tolerance)}`,
                actual: closest === null ? 'not a number' : render(closest),
                message: `${step.label} — it never got within ${render(expect.tolerance)} of ${render(expect.value)} in ${expect.withinMs} ms`,
              },
            }
          }

          // "Settled" is a second claim: holding the band is what a loop is for.
          const holdScans = Math.max(0, Math.round((expect.forMs ?? 0) / scanPeriod))
          for (let index = 0; index < holdScans; index += 1) {
            const faultedInside = faultResult()
            if (faultedInside) return faultedInside
            const value = readNumber()
            if (!inBand(value)) {
              return {
                id: testCase.id,
                title: testCase.title,
                passed: false,
                scans: station.scanCount(),
                failure: {
                  caseId: testCase.id,
                  scan: station.scanCount(),
                  simTimeMs: station.simTimeMs(),
                  tag: expect.tag,
                  expected: `between ${render(expect.value - expect.tolerance)} and ${render(expect.value + expect.tolerance)}`,
                  actual: value === null ? 'not a number' : render(value),
                  message: `${step.label} — it arrived, then left the band ${station.scanCount() - arrivedAt} Scans later`,
                },
              }
            }
            station.step(1)
          }
          continue
        }

        if (expect.kind === 'max') {
          const scans = Math.max(1, Math.round(expect.forMs / scanPeriod))
          let highest: number | null = null
          for (let index = 0; index < scans; index += 1) {
            const faulted = faultResult()
            if (faulted) return faulted
            const value = station.read(expect.tag)
            if (typeof value !== 'number') {
              return {
                id: testCase.id,
                title: testCase.title,
                passed: false,
                scans: station.scanCount(),
                failure: {
                  caseId: testCase.id,
                  scan: station.scanCount(),
                  simTimeMs: station.simTimeMs(),
                  tag: expect.tag,
                  expected: `a number no higher than ${render(expect.limit)}`,
                  actual: render(value),
                  message: `${step.label} — '${expect.tag}' is not a number, so it has no ceiling`,
                },
              }
            }
            if (highest === null || value > highest) highest = value
            if (value > expect.limit) {
              return {
                id: testCase.id,
                title: testCase.title,
                passed: false,
                scans: station.scanCount(),
                failure: {
                  caseId: testCase.id,
                  scan: station.scanCount(),
                  simTimeMs: station.simTimeMs(),
                  tag: expect.tag,
                  expected: `never above ${render(expect.limit)}`,
                  actual: render(value),
                  message: `${step.label} — it went over the ceiling at Scan ${station.scanCount()}`,
                },
              }
            }
            station.step(1)
          }
          continue
        }

        if (expect.kind === 'neverWhile') {
          const scans = Math.max(1, Math.round(expect.forMs / scanPeriod))
          for (let index = 0; index < scans; index += 1) {
            const faulted = faultResult()
            if (faulted) return faulted
            const guarded = same(station.read(expect.whileTag), expect.whileValue)
            const actual = station.read(expect.tag)
            if (guarded && same(actual, expect.value)) {
              return {
                id: testCase.id,
                title: testCase.title,
                passed: false,
                scans: station.scanCount(),
                failure: {
                  ...fail(expect, actual, `${step.label} — at Scan ${station.scanCount()}, while ${expect.whileTag} was ${render(expect.whileValue)}`),
                  expected: `never ${render(expect.value)} while ${expect.whileTag} is ${render(expect.whileValue)}`,
                },
              }
            }
            station.step(1)
          }
          continue
        }

        const scans = Math.max(1, Math.round(expect.forMs / scanPeriod))
        for (let index = 0; index < scans; index += 1) {
          const faulted = faultResult()
          if (faulted) return faulted
          const actual = station.read(expect.tag)
          if (!same(actual, expect.value)) {
            return {
              id: testCase.id,
              title: testCase.title,
              passed: false,
              scans: station.scanCount(),
              failure: fail(expect, actual, `${step.label} — it changed at Scan ${station.scanCount()}`),
            }
          }
          station.step(1)
        }
        continue
      }
    }
  }

  return { id: testCase.id, title: testCase.title, passed: true, scans: station.scanCount(), failure: null }
}

/**
 * Grade a Program against a Lab. Headless and deterministic: the same Program
 * always produces the same failing Scan.
 */
export function gradeLab(lab: Lab, source: string): LabGrade {
  const probe = createStation(lab.cell)
  const loaded = probe.load(source)
  if (!loaded.ok) {
    return {
      passed: false,
      diagnostics: loaded.diagnostics,
      cases: lab.cases.map((testCase) => ({
        id: testCase.id,
        title: testCase.title,
        passed: false,
        scans: 0,
        failure: null,
      })),
      firstFailure: null,
    }
  }

  const cases = lab.cases.map((testCase) => runCase(lab, source, testCase))
  const firstFailure = cases.find((result) => !result.passed)?.failure ?? null
  return {
    passed: cases.every((result) => result.passed),
    diagnostics: null,
    cases,
    firstFailure,
  }
}

/** The steps of the first failing Case, for replaying it in the visible Cell. */
export function failingSteps(lab: Lab, grade: LabGrade): { case: LabCase; steps: readonly LabStep[] } | null {
  const failure = grade.cases.find((result) => !result.passed)
  if (!failure) return null
  const testCase = lab.cases.find((candidate) => candidate.id === failure.id)
  return testCase ? { case: testCase, steps: testCase.steps } : null
}
