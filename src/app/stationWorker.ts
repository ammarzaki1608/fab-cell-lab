import { createStation, LABS } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'
import { createSession } from './session'

// One Cell config for the whole app: the Worker takes it from the Lab registry.
const session = createSession(createStation(LABS[0]!.cell))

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
