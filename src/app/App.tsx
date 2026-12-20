import { useEffect, useMemo, useState } from 'react'
import {
  compileProgram,
  energise,
  findLab,
  LABS,
  lab1,
  labLabel,
  lowerLadder,
  SANDBOX,
  rungOfLine,
  type Diagnostic,
  type Lab,
  type LabCase,
  type LadderDocument,
  type TagDecl,
  type TagSnapshotValue,
  type TagValue,
} from '../station'
import { AlarmBanner } from './AlarmBanner'
import { Editor } from './Editor'
import { FaultPanel } from './FaultPanel'
import { LadderEditor } from './LadderEditor'
import { LabPanel } from './LabPanel'
import { MESPanel } from './MESPanel'
import { browserStore, loadProgress, saveProgress, type EditorMode, type LabProgress } from './progress'
import { Scene } from './Scene'
import { CAMERA_PRESETS, type CameraPreset } from './scene/cameras'
import { SCADAPanel } from './SCADAPanel'
import { ShareLink } from './ShareLink'
import { programFromHash } from './share'
import { acknowledge, createScadaState, record } from './scada'
import { SceneBoundary } from './SceneBoundary'
import { useStation } from './useStation'

const STORE = browserStore()
const LAB_KEY = 'fab-cell-lab:selected-lab'

// What each Tag holds before the first Scan: a Cell may declare a start state,
// and the panel must show that state rather than assuming FALSE.
const initialValuesFor = (lab: Lab): Record<string, TagSnapshotValue> =>
  Object.fromEntries(
    lab.cell.tags.map((tag) => [
      tag.name,
      tag.arrayLength !== undefined
        ? new Array<TagValue>(tag.arrayLength).fill(tag.initial ?? (tag.type === 'BOOL' ? false : 0))
        : (tag.initial ?? (tag.type === 'BOOL' ? false : 0)),
    ]),
  )

const restoredLab = (): Lab => findLab(STORE.get(LAB_KEY) ?? '') ?? lab1

/** The Program a saved session was working on: the rungs' lowering, or the typed text. */
const programOf = (progress: LabProgress): string => {
  if (progress.mode === 'ladder' && progress.ladder !== null) {
    const result = lowerLadder(progress.ladder)
    if (result.ok) return result.source
  }
  return progress.source
}

/**
 * A 25-slot wafer map printed as a list of numbers is unreadable and its
 * interesting content is "which slots are on". So an array Tag shows its count
 * and the slots that are set, in the IEC 1..25 numbering the Program uses.
 */
function ArrayValue({ tag, value }: { tag: TagDecl; value: readonly TagValue[] }) {
  const from = tag.arrayFrom ?? 0
  const on = value.flatMap((element, index) => (element === true || Number(element) !== 0 ? [from + index] : []))
  return (
    <code title={`[${value.map((element) => (element === true ? 1 : Number(element))).join(', ')}]`}>
      {on.length}/{value.length}
      {on.length > 0 && <span className="muted"> · {on.join(' ')}</span>}
    </code>
  )
}

export default function App() {
  const station = useStation()
  // A shared link is applied once, on the way in: it carries a Program, not a
  // Lab, so it always opens the Sandbox — a stranger's Program cannot land in
  // somebody's Lab progress. After that the URL stops being a source of truth.
  const [shared] = useState(() => programFromHash(window.location.hash))
  const [labId, setLabId] = useState(() => (shared !== null ? SANDBOX.id : restoredLab().id))
  const LAB = findLab(labId) ?? lab1
  const CELL = LAB.cell
  const INITIAL_VALUES = useMemo(() => initialValuesFor(LAB), [LAB])
  const [restored] = useState<LabProgress>(() =>
    shared !== null
      ? { source: shared, passed: [], ladder: null, mode: 'st' }
      : loadProgress(STORE, restoredLab()),
  )
  const [preset, setPreset] = useState<CameraPreset['id']>('operator')
  const [showLabels, setShowLabels] = useState(true)
  const [takeBack, setTakeBack] = useState(0)

  // Choosing a view also takes the camera back from the user; pressing the
  // button you are already on re-frames instead of doing nothing.
  const choosePreset = (id: CameraPreset['id']) => {
    setPreset(id)
    setTakeBack((count) => count + 1)
  }
  const [source, setSource] = useState(restored.source)
  const [passedIds, setPassedIds] = useState<readonly string[]>(restored.passed)
  // The ladder is a second view of the same Program, not a second Program: it
  // lowers to Structured Text and what is graded is that text.
  const [mode, setMode] = useState<EditorMode>(restored.mode)
  const [ladderDoc, setLadderDoc] = useState<LadderDocument | null>(restored.ladder)

  // Switching Lab switches Programs too: progress is per Lab, and a Program
  // written for the door interlock has no business being graded as a handoff.
  const chooseLab = (id: string) => {
    const next = findLab(id)
    if (!next || next.id === labId) return
    const saved = loadProgress(STORE, next)
    setLabId(next.id)
    setSource(saved.source)
    setPassedIds(saved.passed)
    setLadderDoc(saved.ladder)
    setMode(saved.mode)
    STORE.set(LAB_KEY, next.id)
    station.load(programOf(saved))
  }
  // Opening a shared link: load it so the first press of Run runs it, remember
  // the Sandbox as the chosen Program, and clear the hash — a reload after
  // edits must restore the edits, not re-apply an old link over them.
  useEffect(() => {
    if (shared === null) return
    STORE.set(LAB_KEY, SANDBOX.id)
    station.load(shared)
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the way in
  }, [])

  const [scrubTo, setScrubTo] = useState<number | null>(null)
  const [liveDiagnostics, setLiveDiagnostics] = useState<readonly Diagnostic[]>([])
  // The SCADA station keeps its own memory: alarms, the trend ring buffer, the
  // event log and the E10 clock. It is fed Snapshots and nothing else.
  const [scada, setScada] = useState(() => createScadaState())
  const [rightTab, setRightTab] = useState<'tags' | 'scada'>('tags')

  useEffect(() => {
    setScada((previous) => record(previous, station.snapshot, CELL.tags))
  }, [station.snapshot, CELL.tags])

  const ackAlarm = (id: string) => setScada((previous) => acknowledge(previous, id, station.snapshot.simTimeMs))

  // Progress is written back as the learner works, not on unload: closing the
  // tab must not cost them the Program they were half way through.
  useEffect(() => {
    const timer = setTimeout(() => saveProgress(STORE, LAB, { source, passed: passedIds, ladder: ladderDoc, mode }), 300)
    return () => clearTimeout(timer)
  }, [source, passedIds, ladderDoc, mode])

  // A replay runs the Program in the editor, which the learner may not have
  // loaded yet: grading is headless and does not touch the visible Station.
  const replayCase = (testCase: LabCase) => {
    if (program === null) return
    station.load(program)
    station.startReplay(testCase.title, testCase.steps, testCase.foup ?? null)
  }

  /**
   * Show the reference at work, without asking the learner to write it first.
   *
   * The demo is the Lab's first Case played through the Cell at a quarter
   * speed: the same replay the Grader offers on a failure, but with a Program
   * that passes. The editor gets the reference too — watching a machine move
   * without the code beside it teaches nothing.
   */
  const watchReference = () => {
    const demo = LAB.cases[0]
    if (demo === undefined) return
    // In ladder the reference is the reference rung, lowered — the same Program.
    const ladderReference = mode === 'ladder' ? LAB.ladder?.reference : undefined
    if (ladderReference !== undefined) {
      const result = lowerLadder(ladderReference)
      if (result.ok) {
        setLadderDoc(ladderReference)
        station.load(result.source)
        station.startReplay(demo.title, demo.steps, demo.foup ?? null, 0.5)
        return
      }
    }
    setSource(LAB.reference)
    station.load(LAB.reference)
    station.startReplay(demo.title, demo.steps, demo.foup ?? null, 0.5)
  }

  /** Load the Lab's starting Program, in whichever editor the learner is in. */
  const loadStarting = () => {
    if (mode === 'ladder' && LAB.ladder !== undefined) setLadderDoc(LAB.ladder.starting)
    else setSource(LAB.starting)
  }

  // What is loaded, graded and replayed: the typed Program, or the text the
  // rungs lower to. A ladder that does not lower has no Program at all, and
  // every action that would load one is refused rather than run half of it.
  const lowering = useMemo(
    () => (mode === 'ladder' && ladderDoc !== null ? lowerLadder(ladderDoc) : null),
    [mode, ladderDoc],
  )
  const program = mode === 'ladder' ? (lowering?.ok === true ? lowering.source : null) : source

  // The editor checks the Program as it is typed, with the same checker the
  // Station runs — so nothing loads that the learner has not already seen fail.
  useEffect(() => {
    if (program === null) {
      setLiveDiagnostics([])
      return
    }
    const timer = setTimeout(() => {
      const result = compileProgram(program, CELL.tags)
      setLiveDiagnostics(result.ok ? [] : result.diagnostics)
    }, 250)
    return () => clearTimeout(timer)
  }, [program])

  const shown = station.inspected ?? station.snapshot
  const values = { ...INITIAL_VALUES, ...shown.values }
  // The dial reads what the Program made of the gauge, not the chamber itself.
  const pressureMbar =
    typeof values.PressureMbar === 'number' ? values.PressureMbar : 0
  const doorOpen = typeof values.DoorPosition === 'number' ? values.DoorPosition : 0
  const numberAt = (name: string): number => (typeof values[name] === 'number' ? (values[name] as number) : 0)
  const oht = {
    vehiclePosition: numberAt('VehiclePosition'),
    hoistPosition: numberAt('HoistPosition'),
    carrierOnPort: values.CarrierPresent === true,
    carrierOnVehicle: values.CS_0 === true,
    // Labs 1 and 2 have no clamp or dock: their Tags do not exist, and absent
    // reads as 0, which is exactly where an uncommanded plate belongs.
    dockPosition: numberAt('DockPosition'),
    clampPosition: numberAt('ClampPosition'),
    // Lab 4: the carrier the Station actually holds, and the map the Program has
    // written so far. The wafers are drawn either way; the map only lights them.
    foup: station.foup,
    ...(Array.isArray(values.SlotMap) ? { slotMap: values.SlotMap as readonly boolean[] } : {}),
    mapDone: values.MapDone === true,
    // Lab 6: wafers that are out of the carrier are drawn where they are, not in
    // the stack — so the carrier cannot look like it still has all 25.
    wafersAway: (values.VacuumOk === true ? 1 : 0) + (values.AlignerWaferPresent === true ? 1 : 0) + (values.ChamberWaferPresent === true ? 1 : 0),
  }
  const transfer = {
    theta: numberAt('RobotTheta'),
    radius: numberAt('RobotRadius'),
    holding: values.VacuumOk === true,
    alignerWafer: values.AlignerWaferPresent === true,
    alignerAngle: numberAt('AlignerAngle'),
    chamberWafer: values.ChamberWaferPresent === true,
    slitOpen: numberAt('SlitValvePosition'),
  }
  const viewing = station.inspected !== null

  // Power flow is a reading of the Scan on screen, so it lights the rungs even
  // while a past Scan is being inspected.
  const power =
    mode === 'ladder' && ladderDoc !== null
      ? energise(ladderDoc, { values, instances: shown.instances })
      : null

  // One list of what is wrong, wherever the learner is: Structured Text lines,
  // or the rung they came from once the text is a lowering of rungs.
  const problems: readonly { readonly where: string; readonly message: string }[] =
    mode === 'ladder'
      ? lowering === null
        ? []
        : lowering.ok
          ? liveDiagnostics.map((diagnostic) => {
              const span = rungOfLine(lowering.spans, diagnostic.line)
              return {
                where: span === null ? `${diagnostic.line}:${diagnostic.column}` : `Rung ${span.rungIndex + 1}`,
                message: diagnostic.message,
              }
            })
          : lowering.diagnostics.map((diagnostic) => ({
              where: `Rung ${diagnostic.rungIndex + 1}`,
              message: diagnostic.message,
            }))
      : (liveDiagnostics.length > 0 ? liveDiagnostics : station.diagnostics).map((diagnostic) => ({
          where: `${diagnostic.line}:${diagnostic.column}`,
          message: diagnostic.message,
        }))

  const loadCurrent = () => {
    if (program !== null) station.load(program)
  }

  const forcedSet = useMemo(() => new Set(station.forced), [station.forced])

  // 1/2/3 switch view, L toggles the labels. Ignored while typing, so a Program
  // may contain the digit 1 without the camera moving.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const index = Number(event.key) - 1
      if (index >= 0 && index < CAMERA_PRESETS.length) {
        setPreset(CAMERA_PRESETS[index].id)
        setTakeBack((count) => count + 1)
      }
      if (event.key.toLowerCase() === 'l') setShowLabels((shown) => !shown)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggleForce = (name: string) => {
    if (forcedSet.has(name)) station.force(name, null)
    else station.force(name, station.snapshot.values[name] === true ? false : true)
  }

  const scrub = (scan: number) => {
    setScrubTo(scan)
    if (scan >= station.range.last) {
      station.clearInspection()
    } else {
      station.inspect(scan)
    }
  }

  return (
    <div className="app">
      <section className="pane pane--left">
        <header>
          <h1>Fab Cell Lab</h1>
          <label className="labpick">
            Lab
            <select value={LAB.id} onChange={(event) => chooseLab(event.target.value)}>
              {LABS.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {labLabel(candidate)}
                </option>
              ))}
              <option value={SANDBOX.id}>{SANDBOX.title} · the whole Cell, nothing graded</option>
            </select>
          </label>
          <p className="tagline">{labLabel(LAB)}</p>
        </header>
        <LabPanel
          lab={LAB}
          // What gets graded is the Program: the typed text, or the text the
          // rungs lower to. In ladder the text editor's contents are not it.
          source={program ?? ''}
          passedIds={passedIds}
          onPassed={setPassedIds}
          onReplay={replayCase}
          onLoadStarting={loadStarting}
          onWatchReference={watchReference}
          blocked={program === null ? 'These rungs do not lower to a Program yet — fix the rungs below.' : undefined}
        />
        <div className="tabs" role="tablist">
          <button
            role="tab"
            aria-selected={mode === 'st'}
            className={mode === 'st' ? 'tabs__tab tabs__tab--on' : 'tabs__tab'}
            onClick={() => setMode('st')}
          >
            Structured Text
          </button>
          <button
            role="tab"
            aria-selected={mode === 'ladder'}
            className={mode === 'ladder' ? 'tabs__tab tabs__tab--on' : 'tabs__tab'}
            disabled={LAB.ladder === undefined}
            title={
              LAB.ladder === undefined
                ? "This Lab's logic is a sequence of steps, and a rung pictures a boolean equation, not a CASE."
                : 'Draw the same Program as rungs. Ladder lowers to the Structured Text it pictures.'
            }
            onClick={() => setMode('ladder')}
          >
            Ladder
          </button>
        </div>
        {mode === 'ladder' && ladderDoc !== null ? (
          <LadderEditor
            doc={ladderDoc}
            power={power}
            tags={CELL.tags}
            lowered={lowering?.ok === true ? lowering.source : null}
            onChange={setLadderDoc}
          />
        ) : (
          <Editor source={source} diagnostics={liveDiagnostics} onChange={setSource} onLoad={loadCurrent} />
        )}
        <div className="controls">
          <button disabled={program === null} onClick={loadCurrent}>
            Load
          </button>
          <button className={station.running ? 'primary' : ''} onClick={() => station.run(!station.running)}>
            {station.running ? 'Pause' : 'Run'}
          </button>
          <button onClick={() => station.step(1)}>Step 1</button>
          <button onClick={() => station.step(10)}>Step 10</button>
          <button onClick={() => station.reset()}>Reset</button>
        </div>
        {LAB.id === SANDBOX.id && <ShareLink program={program} openedFromLink={shared !== null} />}
        <label className="speed">
          Speed {station.speed.toFixed(2)}×
          <input
            type="range"
            min={0.25}
            max={8}
            step={0.25}
            value={station.speed}
            onChange={(event) => station.setSpeed(Number(event.target.value))}
          />
        </label>
        {station.fault && (
          <p className="fault">
            <strong>Scan stopped{station.fault.line ? ` at line ${station.fault.line}` : ''}.</strong>{' '}
            {station.fault.message}
          </p>
        )}
        <FaultPanel injections={station.injections} onInject={station.inject} onRepair={station.repair} />
        {problems.length > 0 && (
          <ul className="diagnostics">
            {problems.map((problem, index) => (
              <li key={index}>
                <span className="where">{problem.where}</span> {problem.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pane pane--scene">
        <AlarmBanner scada={scada} onAck={ackAlarm} />
        <div className="stage">
        <SceneBoundary>
          <Scene
            doorOpen={doorOpen}
            oht={oht}
            transfer={transfer}
            pressureMbar={pressureMbar}
            presetId={preset}
            takeBack={takeBack}
            showLabels={showLabels}
          />
        </SceneBoundary>
        <div className="views">
          {CAMERA_PRESETS.map((candidate, index) => (
            <button
              key={candidate.id}
              className={candidate.id === preset ? 'views__button views__button--on' : 'views__button'}
              onClick={() => choosePreset(candidate.id)}
              title={`${candidate.purpose} (key ${index + 1})`}
            >
              {candidate.label}
            </button>
          ))}
          <button
            className={showLabels ? 'views__button views__button--on' : 'views__button'}
            onClick={() => setShowLabels((shown) => !shown)}
            title="Show or hide Tag labels (key L)"
          >
            Tags
          </button>
        </div>
        <div className="hud">
          {viewing ? `inspecting scan ${shown.scan}` : `scan ${shown.scan}`} ·{' '}
          {(shown.simTimeMs / 1000).toFixed(2)} s sim
          {viewing && <button className="hud__back" onClick={() => { station.clearInspection(); station.run(true) }}>back to live</button>}
        </div>
        {station.replay && (
          <div className={`replay ${station.replay.stuck ? 'replay--stuck' : ''}`}>
            <strong>Replay · {station.replay.caseTitle}</strong>
            <span>
              step {station.replay.step}/{station.replay.total}
            </span>
            {station.replay.label && <span className="replay__label">{station.replay.label}</span>}
            {station.replay.stuck && <span className="replay__stuck">the Cell disagrees with the Case here</span>}
          </div>
        )}
        </div>
      </section>

      <section className="pane pane--right">
        {/* The panel belongs to the Lab that teaches the host interface, not to
            every Lab whose Cell happens to carry the Tags. */}
        {LAB.mes && (
          <MESPanel tags={CELL.tags} values={values} onSetInput={station.setInput} />
        )}
        <div className="tabs" role="tablist">
          <button
            role="tab"
            aria-selected={rightTab === 'tags'}
            className={rightTab === 'tags' ? 'tabs__tab tabs__tab--on' : 'tabs__tab'}
            onClick={() => setRightTab('tags')}
          >
            Tags
          </button>
          <button
            role="tab"
            aria-selected={rightTab === 'scada'}
            className={rightTab === 'scada' ? 'tabs__tab tabs__tab--on' : 'tabs__tab'}
            onClick={() => setRightTab('scada')}
          >
            SCADA
          </button>
        </div>
        {rightTab === 'scada' ? (
          <SCADAPanel tags={CELL.tags} scada={scada} onAck={ackAlarm} />
        ) : (
        <>
        <table>
          <thead>
            <tr>
              <th>Tag</th>
              <th>Value</th>
              <th>Last written by</th>
            </tr>
          </thead>
          <tbody>
            {CELL.tags
              // A hidden Tag is the simulator's own record of the process, not a
              // signal a panel can read. Showing it would hand the learner the
              // number the Lab exists to make them measure.
              .filter((tag) => tag.hidden !== true)
              .map((tag) => {
                const { name } = tag
              const value = values[name] ?? false
              const isInput = tag.direction === 'input'
              const isBoolInput = isInput && tag.type === 'BOOL'
              const isForced = forcedSet.has(name)
              return (
                <tr key={name} className={`tag ${isInput ? 'tag--input' : ''} ${isForced ? 'tag--forced' : ''}`}>
                  <td>{name}</td>
                  <td>
                    {isBoolInput ? (
                      <button onClick={() => toggleForce(name)}>
                        {value === true ? 'TRUE' : 'FALSE'}
                        {isForced && <span className="badge">forced</span>}
                      </button>
                    ) : Array.isArray(value) ? (
                      <ArrayValue tag={tag} value={value} />
                    ) : typeof value === 'number' ? (
                      // A step number is not a measurement: INT Tags print as
                      // integers, so `SequenceStep` reads 40 and not 40.000.
                      tag.type === 'INT' || tag.type === 'DINT' ? String(Math.round(value)) : value.toFixed(3)
                    ) : value === true ? (
                      'TRUE'
                    ) : (
                      'FALSE'
                    )}
                  </td>
                  <td className="muted">{shown.lastWriter[name] ?? '—'}</td>
                </tr>
                )
              })}
          </tbody>
        </table>

        {Object.keys(shown.instances).length > 0 && (
          <>
            <h2 className="scans-heading">Instances</h2>
            <table className="instances">
              <thead>
                <tr>
                  <th>Instance</th>
                  {Object.keys(Object.values(shown.instances)[0] ?? {}).map((member) => (
                    <th key={member}>{member}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(shown.instances).map(([name, members]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    {Object.keys(Object.values(shown.instances)[0] ?? {}).map((member) => {
                      const value = members[member]
                      return (
                        <td key={member}>
                          {typeof value === 'number' ? (Number.isInteger(value) ? value : value.toFixed(1)) : value === true ? 'TRUE' : 'FALSE'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        </>
        )}

        <h2 className="scans-heading">Scan history</h2>
        <input
          className="scrubber"
          type="range"
          min={station.range.first}
          max={Math.max(station.range.last, 1)}
          value={scrubTo ?? station.range.last}
          onChange={(event) => scrub(Number(event.target.value))}
          aria-label="Scan history"
        />
        <p className="hint">
          Scans {station.range.first}–{station.range.last} held. Drag to inspect a past Scan: every Tag value and the
          line that last wrote it. Input toggles are forces — press again to release.
        </p>
      </section>
    </div>
  )
}
