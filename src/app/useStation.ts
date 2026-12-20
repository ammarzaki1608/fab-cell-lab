import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FoupContent, LabStep, PlantFault, ScanSnapshot, StationFault, TagValue } from '../station'
import type { ClientMessage, ReplayStatus, WorkerMessage } from './protocol'
import { createStationClient, type StationClient } from './stationClient'

const emptySnapshot: ScanSnapshot = { scan: 0, simTimeMs: 0, values: {}, lastWriter: {}, instances: {} }

export function useStation() {
  const clientRef = useRef<StationClient | null>(null)
  const [snapshot, setSnapshot] = useState<ScanSnapshot>(emptySnapshot)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [diagnostics, setDiagnostics] = useState<readonly { line: number; column: number; message: string }[]>([])
  const [loaded, setLoaded] = useState(false)
  const [forced, setForced] = useState<readonly string[]>([])
  const [range, setRange] = useState<{ first: number; last: number }>({ first: 0, last: 0 })
  const [inspected, setInspected] = useState<ScanSnapshot | null>(null)
  const [fault, setFault] = useState<StationFault | null>(null)
  const [injections, setInjections] = useState<readonly PlantFault[]>([])
  const [replay, setReplay] = useState<ReplayStatus | null>(null)
  const [foup, setFoup] = useState<FoupContent | null>(null)

  useEffect(() => {
    const client = createStationClient((message: WorkerMessage) => {
      if (message.type === 'state') {
        setSnapshot(message.snapshot)
        setRunning(message.running)
        setSpeed(message.speed)
        setForced(message.forced)
        setRange({ first: message.firstScan, last: message.lastScan })
        setFault(message.fault)
        setInjections(message.injections)
        setReplay(message.replay)
        setFoup(message.foup)
      } else if (message.type === 'inspected') {
        setInspected(message.snapshot)
      } else if (message.type === 'loaded') {
        setLoaded(message.ok)
        setDiagnostics(message.ok ? [] : message.diagnostics)
      }
    })
    clientRef.current = client
    return () => client.close()
  }, [])

  const send = useCallback((message: ClientMessage) => clientRef.current?.send(message), [])

  return useMemo(
    () => ({
      snapshot,
      running,
      speed,
      diagnostics,
      loaded,
      forced,
      range,
      inspected,
      fault,
      injections,
      replay,
      foup,
      load: (source: string) => send({ type: 'load', source }),
      run: (value: boolean) => send({ type: 'run', running: value }),
      setSpeed: (value: number) => send({ type: 'speed', speed: value }),
      step: (count = 1) => send({ type: 'step', count }),
      setInput: (name: string, value: TagValue) => send({ type: 'setInput', name, value }),
      force: (name: string, value: TagValue | null) => send({ type: 'force', name, value }),
      inspect: (scan: number) => send({ type: 'inspect', scan }),
      clearInspection: () => setInspected(null),
      reset: () => send({ type: 'reset' }),
      inject: (fault: PlantFault) => send({ type: 'inject', fault }),
      repair: (tag: string) => send({ type: 'repair', tag }),
      startReplay: (
        caseTitle: string,
        steps: readonly LabStep[],
        foup: FoupContent | null = null,
        speed?: number,
      ) => send({ type: 'replay', caseTitle, steps, foup, ...(speed === undefined ? {} : { speed }) }),
    }),
    [snapshot, running, speed, diagnostics, loaded, forced, range, inspected, fault, injections, replay, foup, send],
  )
}
