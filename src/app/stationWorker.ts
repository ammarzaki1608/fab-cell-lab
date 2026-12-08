import { createStation, efemCell } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'
import { createSession } from './session'

// One Cell for the whole app. The Labs are different lessons about the same
// machine, so a Lab switch does not rebuild the Station.
const session = createSession(createStation(efemCell))

const post = (message: WorkerMessage) => self.postMessage(message)

let last = performance.now()
setInterval(() => {
  const now = performance.now()
  const wallMs = now - last
  last = now
  post(session.tick(wallMs))
}, 33)

self.onmessage = (event: MessageEvent<ClientMessage>) => {
  for (const message of session.handle(event.data)) post(message)
  post(session.tick(0))
}
