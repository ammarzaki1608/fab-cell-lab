import { createStation, LABS } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'
import { createSession } from './session'

export interface StationClient {
  send(message: ClientMessage): void
  close(): void
}

export interface ClientDeps {
  /** Injectable so a test can prove the fallback works. */
  readonly makeWorker?: () => Worker | null
  /** How long to wait for the Worker's first message before distrusting it. */
  readonly startTimeoutMs?: number
}

const FRAME_MS = 33
const START_TIMEOUT_MS = 1500

/**
 * The Station runs in a Web Worker so a heavy Program cannot stall the UI.
 *
 * Not every engine that reports `Worker` actually runs one — some embedded
 * webviews expose the constructor and silently do nothing — so a Worker that
 * has not posted within a second is abandoned in favour of an inline session.
 * Both paths speak the same protocol; nothing above this file can tell them
 * apart, and the learner never sees a frozen page.
 */
export function createStationClient(
  onMessage: (message: WorkerMessage) => void,
  deps: ClientDeps = {},
): StationClient {
  let closed = false
  let inline: StationClient | null = null
  // Messages sent before the Worker has proved itself, replayed if it never does.
  const pending: ClientMessage[] = []
  let worker: Worker | null = null
  let watchdog: ReturnType<typeof setTimeout> | null = null

  const deliver = (message: WorkerMessage): void => {
    if (!closed) onMessage(message)
  }

  const startInline = (): void => {
    if (closed || inline) return
    if (watchdog) clearTimeout(watchdog)
    watchdog = null
    if (worker) {
      worker.onmessage = null
      worker.terminate()
      worker = null
    }

    const session = createSession(createStation(LABS[0]!.cell))
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const wallMs = now - last
      last = now
      deliver(session.tick(wallMs))
    }, FRAME_MS)

    inline = {
      send: (message) => {
        for (const reply of session.handle(message)) deliver(reply)
        deliver(session.tick(0))
      },
      close: () => clearInterval(timer),
    }
    deliver(session.tick(0))
    // A learner who loads their Program in the first second must not lose it.
    for (const message of pending.splice(0)) inline.send(message)
  }

  const makeWorker = deps.makeWorker ?? (() => {
    if (typeof Worker === 'undefined') return null
    try {
      return new Worker(new URL('./stationWorker.ts', import.meta.url), { type: 'module' })
    } catch {
      return null
    }
  })

  try {
    worker = makeWorker()
  } catch {
    worker = null
  }

  if (worker) {
    let heard = false
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      heard = true
      pending.length = 0
      deliver(event.data)
    }
    worker.onerror = () => startInline()
    watchdog = setTimeout(() => {
      if (!heard) startInline()
    }, deps.startTimeoutMs ?? START_TIMEOUT_MS)
  } else {
    startInline()
  }

  return {
    send: (message) => {
      if (inline) {
        inline.send(message)
        return
      }
      pending.push(message)
      worker?.postMessage(message)
    },
    close: () => {
      closed = true
      if (watchdog) clearTimeout(watchdog)
      worker?.terminate()
      inline?.close()
    },
  }
}
