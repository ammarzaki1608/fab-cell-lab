import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ScanSnapshot, TagValue } from '../station'
import type { ClientMessage, WorkerMessage } from './protocol'

const emptySnapshot: ScanSnapshot = { scan: 0, simTimeMs: 0, values: {}, lastWriter: {} }

export function useStation() {
  const workerRef = useRef<Worker | null>(null)
  const [snapshot, setSnapshot] = useState<ScanSnapshot>(emptySnapshot)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [diagnostics, setDiagnostics] = useState<readonly { line: number; column: number; message: string }[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const worker = new Worker(new URL('./stationWorker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data
      if (message.type === 'state') {
        setSnapshot(message.snapshot)
        setRunning(message.running)
        setSpeed(message.speed)
      } else if (message.type === 'loaded') {
        setLoaded(message.ok)
        setDiagnostics(message.ok ? [] : message.diagnostics)
      }
    }
    return () => worker.terminate()
  }, [])

  const send = useCallback((message: ClientMessage) => workerRef.current?.postMessage(message), [])

  return useMemo(
    () => ({
      snapshot,
      running,
      speed,
      diagnostics,
      loaded,
      load: (source: string) => send({ type: 'load', source }),
      run: (value: boolean) => send({ type: 'run', running: value }),
      setSpeed: (value: number) => send({ type: 'speed', speed: value }),
      step: (count = 1) => send({ type: 'step', count }),
      setInput: (name: string, value: TagValue) => send({ type: 'setInput', name, value }),
      reset: () => send({ type: 'reset' }),
    }),
    [snapshot, running, speed, diagnostics, loaded, send],
  )
}
