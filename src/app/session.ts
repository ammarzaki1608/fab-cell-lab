import type { Diagnostic, FoupContent, LabStep, PlantFault, ScanSnapshot, Station, StationFault } from '../station'
import type { ClientMessage, ReplayStatus, WorkerMessage } from './protocol'

const same = (left: unknown, right: unknown): boolean => {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index])
  }
  return left === right
}

interface Replay {
  readonly caseTitle: string
  readonly steps: readonly LabStep[]
  index: number
  /** Time left in the step that is currently holding the replay. */
  waitMs: number
  label: string | null
  stuck: boolean
  /** A "must stay" check saw the wrong value; reported when its window ends. */
  violated: boolean
  /** An "approaches" check has been inside its band at least once. */
  reached: boolean
  /** How much longer it has to stay inside the band before the check is met. */
  settleMs: number
}

export interface SessionState {
  readonly running: boolean
  readonly speed: number
  readonly loaded: boolean
  readonly diagnostics: readonly Diagnostic[]
  readonly snapshot: ScanSnapshot
  readonly forced: readonly string[]
  readonly firstScan: number
  readonly lastScan: number
  readonly fault: StationFault | null
  readonly injections: readonly PlantFault[]
  readonly replay: ReplayStatus | null
  readonly foup: FoupContent | null
}

export interface Session {
  readonly state: SessionState
  handle(message: ClientMessage): WorkerMessage[]
  tick(wallMs: number): WorkerMessage
}

export function createSession(station: Station): Session {
  let running = false
  let speed = 1
  let loaded = false
  let diagnostics: readonly Diagnostic[] = []
  let lastSource: string | null = null
  let replay: Replay | null = null

  const replayStatus = (): ReplayStatus | null =>
    replay === null
      ? null
      : {
          caseTitle: replay.caseTitle,
          step: Math.min(replay.index + 1, replay.steps.length),
          total: replay.steps.length,
          label: replay.label,
          stuck: replay.stuck,
        }

  /**
   * How long a step may take before the replay calls it stuck.
   *
   * Every step that waits for something has a deadline, or a replay of a Case
   * that never gets there would sit at that step forever looking busy.
   */
  const waitOf = (step: LabStep): number => {
    if (step.kind === 'advance') return step.ms
    if (step.kind === 'when') return step.timeoutMs
    if (step.kind !== 'check') return 0
    const expect = step.expect
    if (expect.kind === 'becomes') return expect.withinMs
    if (expect.kind === 'approaches') return expect.withinMs + (expect.forMs ?? 0)
    if (expect.kind === 'stays' || expect.kind === 'neverWhile' || expect.kind === 'max') return expect.forMs
    return 0
  }

  /** Enter the step at `index`, loading its wait budget. */
  const enterStep = (state: Replay): void => {
    const step = state.steps[state.index]
    state.label = step === undefined ? null : step.kind === 'check' ? step.label : (step.note ?? state.label)
    if (step === undefined) return
    state.waitMs = waitOf(step)
    // A set is immediate: apply it on entry, then move on. Forced, not written:
    // the Grader forces too, so what the learner watches is what was graded.
    if (step.kind === 'set') {
      station.force(step.tag, step.value)
      state.index += 1
      enterStep(state)
    }
    if (step.kind === 'foup') {
      station.useFoup(step.content)
      state.index += 1
      enterStep(state)
    }
    // A fault of the plant, and its repair: both immediate, both part of what
    // the learner watches happen to the machine.
    if (step.kind === 'inject') {
      station.inject(step.fault)
      state.index += 1
      enterStep(state)
    }
    if (step.kind === 'repair') {
      station.repair(step.tag)
      state.index += 1
      enterStep(state)
    }
  }

  const state = (): SessionState => {
    const history = station.history()
    return {
      running,
      speed,
      loaded,
      diagnostics,
      snapshot: station.snapshot(),
      forced: station.forcedTags(),
      firstScan: history[0]?.scan ?? 0,
      lastScan: history[history.length - 1]?.scan ?? 0,
      fault: station.fault(),
      injections: station.injections(),
      foup: station.foup(),
      replay: replayStatus(),
    }
  }

  /** Walk the Case forward by `advancedMs` of Sim Time. */
  const runReplay = (state: Replay, advancedMs: number): void => {
    let guard = 0
    while (state.index < state.steps.length && !state.stuck && guard < 64) {
      guard += 1
      const current = state.steps[state.index]!
      state.waitMs -= advancedMs

      if (current.kind === 'check') {
        const expect = current.expect
        const actual = station.read(expect.tag)
        if (expect.kind === 'equals') {
          if (!same(actual, expect.value)) state.stuck = true
          else state.index += 1
        } else if (expect.kind === 'neverWhile') {
          // An invariant is watched like a window, but judged on every Scan: the
          // moment the guarded Tag comes up inside it, the replay has its answer.
          const guarded = same(station.read(expect.whileTag), expect.whileValue)
          if (guarded && same(actual, expect.value)) {
            state.stuck = true
            running = false
            return
          }
          if (state.waitMs <= 0) state.index += 1
          else return
        } else if (expect.kind === 'approaches') {
          // A number arriving is one claim; a number staying is another. The
          // replay holds the band for the whole settle window, so a loop that
          // sails through the setpoint on its way somewhere else is visibly
          // still hunting when the check is judged.
          const inBand = typeof actual === 'number' && Math.abs(actual - expect.value) <= expect.tolerance
          if (inBand) {
            if (!state.reached) {
              state.reached = true
              state.settleMs = expect.forMs ?? 0
            } else {
              state.settleMs -= advancedMs
            }
            if (state.settleMs > 0) return
            state.index += 1
          } else if (state.reached) {
            state.stuck = true
            running = false
            return
          } else if (state.waitMs <= 0) {
            state.stuck = true
            running = false
            return
          } else {
            return
          }
        } else if (expect.kind === 'max') {
          if (typeof actual === 'number' && actual > expect.limit) {
            state.stuck = true
            running = false
            return
          }
          if (state.waitMs <= 0) state.index += 1
          else return
        } else if (expect.kind === 'becomes') {
          if (same(actual, expect.value)) state.index += 1
          else if (state.waitMs <= 0) state.stuck = true
          else return
        } else {
          // A "must stay" check is a window, not an instant: watch the whole of
          // it, so the learner sees the door open during the transfer, and only
          // report the disagreement when the window closes.
          if (!same(actual, expect.value)) state.violated = true
          if (state.waitMs <= 0) {
            if (state.violated) {
              state.stuck = true
              running = false
              return
            }
            state.index += 1
          } else {
            return
          }
        }
        if (state.stuck) return
        if (state.index < state.steps.length) return
        enterStep(state)
        return
      }

      if (current.kind === 'when') {
        // A "wait until" step is satisfied the moment the Cell agrees, and is a
        // failure — not a slow step — if it never does.
        if (same(station.read(current.tag), current.value)) {
          state.index += 1
          enterStep(state)
          return
        }
        if (state.waitMs <= 0) {
          state.stuck = true
          running = false
        }
        return
      }

      if (state.waitMs > 0) return
      state.index += 1
      enterStep(state)
      return
    }

    if (state.index >= state.steps.length) replay = null
    if (state.stuck) running = false
  }

  return {
    get state() {
      return state()
    },
    handle(message: ClientMessage): WorkerMessage[] {
      switch (message.type) {
        case 'load': {
          replay = null
          lastSource = message.source
          const result = station.load(message.source)
          loaded = result.ok
          diagnostics = result.ok ? [] : result.diagnostics
          if (result.ok) return [{ type: 'loaded', ok: true, statementCount: result.program.statementCount }]
          return [{ type: 'loaded', ok: false, diagnostics: result.diagnostics }]
        }
        case 'run':
          running = message.running
          return []
        case 'speed':
          speed = message.speed
          return []
        case 'step':
          running = false
          station.step(message.count)
          return []
        case 'setInput':
          station.setInput(message.name, message.value)
          return []
        case 'force':
          if (message.value === null) station.release(message.name)
          else station.force(message.name, message.value)
          return []
        case 'inspect':
          return [{ type: 'inspected', snapshot: station.inspect(message.scan) }]
        case 'reset':
          running = false
          replay = null
          station.reset()
          return []
        case 'inject':
          // A fault the Cell cannot take is refused, not fatal: the Station
          // throws to say so, and a thrown message would kill the session.
          try {
            station.inject(message.fault)
          } catch {
            // unknown Tag, or a factor / leak rate that is not positive
          }
          return []
        case 'repair':
          station.repair(message.tag)
          return []
        case 'replay': {
          if (lastSource === null) return []
          replay = {
            caseTitle: message.caseTitle,
            steps: message.steps,
            index: 0,
            waitMs: 0,
            label: null,
            stuck: false,
            violated: false,
            reached: false,
            settleMs: 0,
          }
          running = false
          // Replay runs on a slowed clock: the point is to watch the machine
          // move. Grading replays want detail; the reference demo wants a
          // whole transfer to fit in one coffee-break's patience.
          speed = message.speed ?? 0.25
          // The Case's own carrier, or the replay shows a different FOUP.
          station.useFoup(message.foup ?? null)
          station.reset()
          station.load(lastSource)
          enterStep(replay)
          return []
        }
      }
    },
    tick(wallMs: number): WorkerMessage {
      const step = replay !== null && !replay.stuck ? Math.min(wallMs, 100) * speed : 0
      if (step > 0 && replay) {
        station.advanceByMs(step)
        runReplay(replay, step)
      } else if (running) {
        station.advanceByMs(Math.min(wallMs, 100) * speed)
        // A fault stops the Station where it is; the session stops with it.
        if (station.fault()) running = false
      }
      const history = station.history()
      return {
        type: 'state',
        snapshot: station.snapshot(),
        running,
        speed,
        forced: station.forcedTags(),
        firstScan: history[0]?.scan ?? 0,
        lastScan: history[history.length - 1]?.scan ?? 0,
        fault: station.fault(),
        injections: station.injections(),
        replay: replayStatus(),
        foup: station.foup(),
      }
    },
  }
}
