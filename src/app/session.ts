import type { Diagnostic, ScanSnapshot, Station } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'

export interface SessionState {
  readonly running: boolean
  readonly speed: number
  readonly loaded: boolean
  readonly diagnostics: readonly Diagnostic[]
  readonly snapshot: ScanSnapshot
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

  const state = (): SessionState => ({
    running,
    speed,
    loaded,
    diagnostics,
    snapshot: station.snapshot(),
  })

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
        case 'reset':
          running = false
          station.reset()
          loaded = false
          return []
      }
    },
    tick(wallMs: number): WorkerMessage {
      if (running) station.advanceByMs(Math.min(wallMs, 100) * speed)
      return {
        type: 'state',
        snapshot: station.snapshot(),
        running,
        speed,
      }
    },
  }
}
