import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkerMessage } from './protocol'
import { createStationClient } from './stationClient'

const collect = () => {
  const messages: WorkerMessage[] = []
  return { messages, onMessage: (message: WorkerMessage) => void messages.push(message) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Station client: Worker with an inline fallback', () => {
  it('runs the Station inline when the engine has no Worker at all', () => {
    const { messages, onMessage } = collect()
    const client = createStationClient(onMessage, { makeWorker: () => null })

    client.send({ type: 'load', source: 'DoorOpenCmd := TRUE;' })

    expect(messages.some((message) => message.type === 'loaded' && message.ok)).toBe(true)
    expect(messages.some((message) => message.type === 'state')).toBe(true)
    client.close()
  })

  it('abandons a Worker that never posts, and the page still works', () => {
    vi.useFakeTimers()
    const { messages, onMessage } = collect()

    const terminate = vi.fn()
    // The trap: a Worker constructor that exists, accepts messages and is silent.
    const silentWorker = { postMessage: vi.fn(), terminate, onmessage: null, onerror: null } as unknown as Worker
    const client = createStationClient(onMessage, { makeWorker: () => silentWorker, startTimeoutMs: 1000 })

    client.send({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    expect(messages).toHaveLength(0)

    vi.advanceTimersByTime(1000)

    expect(terminate).toHaveBeenCalled()
    client.send({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    expect(messages.some((message) => message.type === 'loaded')).toBe(true)
    client.close()
  })

  it('stays on the Worker when it does answer', () => {
    vi.useFakeTimers()
    const { messages, onMessage } = collect()

    let handler: ((event: MessageEvent<WorkerMessage>) => void) | null = null
    const postMessage = vi.fn()
    const worker = {
      postMessage,
      terminate: vi.fn(),
      set onmessage(value: (event: MessageEvent<WorkerMessage>) => void) {
        handler = value
      },
      get onmessage(): (event: MessageEvent<WorkerMessage>) => void {
        return handler ?? (() => {})
      },
      onerror: null,
    } as unknown as Worker

    const client = createStationClient(onMessage, { makeWorker: () => worker, startTimeoutMs: 1000 })

    handler!({ data: { type: 'loaded', ok: true, statementCount: 1 } } as MessageEvent<WorkerMessage>)
    vi.advanceTimersByTime(5000)

    client.send({ type: 'run', running: true })
    expect(postMessage).toHaveBeenCalledWith({ type: 'run', running: true })
    expect(worker.terminate).not.toHaveBeenCalled()
    expect(messages).toHaveLength(1)
    client.close()
  })

  it('replays the messages sent before the fallback, so nothing typed is lost', () => {
    vi.useFakeTimers()
    const { messages, onMessage } = collect()
    const silentWorker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null } as unknown as Worker
    const client = createStationClient(onMessage, { makeWorker: () => silentWorker, startTimeoutMs: 1000 })

    client.send({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    client.send({ type: 'run', running: true })
    messages.length = 0

    vi.advanceTimersByTime(1000)
    vi.advanceTimersByTime(100)

    expect(messages.some((message) => message.type === 'loaded' && message.ok)).toBe(true)
    const last = messages.filter((message) => message.type === 'state').at(-1)!
    expect(last.type === 'state' && last.running).toBe(true)
    client.close()
  })

  it('falls back at once when the Worker throws on construction', () => {
    const { messages, onMessage } = collect()
    const client = createStationClient(onMessage, {
      makeWorker: () => {
        throw new Error('blocked by CSP')
      },
    })
    client.send({ type: 'load', source: 'DoorOpenCmd := TRUE;' })
    expect(messages.some((message) => message.type === 'loaded')).toBe(true)
    client.close()
  })
})
