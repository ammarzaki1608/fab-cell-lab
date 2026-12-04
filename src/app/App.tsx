import { useState } from 'react'
import { loadPortDoorCell } from '../station'
import { Scene } from './Scene'
import { useStation } from './useStation'

const CELL = loadPortDoorCell
const INITIAL_VALUES: Record<string, boolean | number> = Object.fromEntries(
  CELL.tags.map((tag) => [tag.name, tag.type === 'BOOL' ? false : 0]),
)

const STARTER = '// The load port door opens while OPEN is pressed and nothing is interlocked.\nDoorOpenCmd := OpenBtn AND NOT Interlock;\n'
const INPUT_TAGS = ['OpenBtn', 'Interlock'] as const

export default function App() {
  const station = useStation()
  const [source, setSource] = useState(STARTER)
  const values = { ...INITIAL_VALUES, ...station.snapshot.values }
  const doorOpen = typeof values.DoorPosition === 'number' ? values.DoorPosition : 0

  const toggle = (name: string) => station.setInput(name, values[name] !== true)

  return (
    <div className="app">
      <section className="pane pane--left">
        <header>
          <h1>Fab Cell Lab</h1>
          <p className="tagline">Load port door · Lab 0</p>
        </header>
        <textarea
          className="editor"
          value={source}
          spellCheck={false}
          onChange={(event) => setSource(event.target.value)}
          aria-label="Structured Text program"
        />
        <div className="controls">
          <button onClick={() => station.load(source)}>Load</button>
          <button onClick={() => station.run(!station.running)}>{station.running ? 'Stop' : 'Run'}</button>
          <button onClick={() => station.step(1)}>Step 1 Scan</button>
          <button onClick={() => station.reset()}>Reset</button>
        </div>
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
        {station.diagnostics.length > 0 && (
          <ul className="diagnostics">
            {station.diagnostics.map((diagnostic, index) => (
              <li key={index}>
                line {diagnostic.line}, column {diagnostic.column}: {diagnostic.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pane pane--scene">
        <Scene doorOpen={doorOpen} />
        <div className="hud">
          scan {station.snapshot.scan} · {(station.snapshot.simTimeMs / 1000).toFixed(2)} s sim
        </div>
      </section>

      <section className="pane pane--right">
        <h2>Tags</h2>
        <table>
          <thead>
            <tr>
              <th>Tag</th>
              <th>Value</th>
              <th>Last written by</th>
            </tr>
          </thead>
          <tbody>
            {CELL.tags.map(({ name }) => {
              const value = values[name] ?? false
              const isInput = (INPUT_TAGS as readonly string[]).includes(name)
              return (
                <tr key={name} className={isInput ? 'tag tag--input' : 'tag'}>
                  <td>{name}</td>
                  <td>
                    {isInput ? (
                      <button onClick={() => toggle(name)}>{value === true ? 'TRUE' : 'FALSE'}</button>
                    ) : typeof value === 'number' ? (
                      value.toFixed(3)
                    ) : value === true ? (
                      'TRUE'
                    ) : (
                      'FALSE'
                    )}
                  </td>
                  <td className="muted">{station.snapshot.lastWriter[name] ?? '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="hint">
          Press Run, then toggle OpenBtn. The door moves on Sim Time, so dropping the speed to 0.25× shows the damped
          end stop.
        </p>
      </section>
    </div>
  )
}
