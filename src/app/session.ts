import type { Diagnostic, ScanSnapshot, Station, StationFault } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'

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
    }
  }

  return {
    get state() {
      return state()
    },
    handle(message: ClientMessage): WorkerMessage[] {
      switch (message.type) {
        case 'load': {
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
          station.reset()
          loaded = false
          return []
      }
    },
    tick(wallMs: number): WorkerMessage {
      if (running) {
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
      }
    },
  }
}
