import { useEffect, useRef, useState } from 'react'
import type { TagDecl, TagSnapshotValue, TagValue } from '../station'
import { E10_MEANING, readMes, recipeSummary } from './mes'

/**
 * The MES panel: the host side of a 300 mm tool.
 *
 * It writes host requests and reads what the tool reports, and it can do nothing
 * else — no Cell, no mechanisms, no matter what. That is not a limitation of this
 * component, it is the interface of a real fab: the MES is a different computer
 * owned by a different group, and the only thing the two machines share is Tags.
 */
interface MESPanelProps {
  readonly tags: readonly TagDecl[]
  readonly values: Record<string, TagSnapshotValue>
  readonly onSetInput: (name: string, value: TagValue) => void
}

const RECIPES = [1, 2, 3] as const

export function MESPanel({ tags, values, onSetInput }: MESPanelProps) {
  const mes = readMes(tags, values)
  // A reset is a button somebody presses, not a switch somebody leaves on.
  const [resetting, setResetting] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  if (!mes) return null

  const modeTag = tags.find((tag) => tag.name === 'HostMode')
  const mode = Math.round(typeof values.HostMode === 'number' ? values.HostMode : 0)
  const switchFor = (name: string, label: string, hint: string) => (
    <button
      className={`mes__switch ${values[name] === true ? 'mes__switch--on' : ''}`}
      onClick={() => onSetInput(name, values[name] !== true)}
      title={hint}
    >
      <span className="mes__dot" />
      {label}
    </button>
  )

  const pressReset = () => {
    setResetting(true)
    onSetInput('ResetBtn', true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      onSetInput('ResetBtn', false)
      setResetting(false)
    }, 250)
  }

  return (
    <section className="mes">
      <header className="mes__head">
        <h2>MES</h2>
        <span className="mes__host">host</span>
      </header>

      <div className={`mes__state mes__state--${mes.tone}`} title={E10_MEANING[mes.stateName] ?? 'Not a state this tool reports.'}>
        <span className="mes__state-name">{mes.stateName}</span>
        <span className="mes__state-code">E10 · {mes.stateValue}</span>
      </div>

      <dl className="mes__facts">
        <div>
          <dt>Lot</dt>
          <dd>{mes.lotActive ? 'running' : 'none'}</dd>
        </div>
        <div>
          <dt>Lots done</dt>
          <dd>{mes.lotsDone}</dd>
        </div>
        <div>
          <dt>Recipe</dt>
          <dd>{mes.loadedRecipe}</dd>
        </div>
        {recipeSummary(mes).map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>

      <h3>Recipe</h3>
      <div className="mes__row">
        {RECIPES.map((recipe) => (
          <button
            key={recipe}
            className={`mes__pick ${mes.loadedRecipe === recipe ? 'mes__pick--on' : ''}`}
            onClick={() => onSetInput('HostRecipe', recipe)}
            title={`Ask for recipe ${recipe}. A download is refused while a lot runs.`}
          >
            {recipe}
          </button>
        ))}
      </div>

      <h3>Mode</h3>
      <div className="mes__row">
        {(modeTag?.enum ?? []).map((member, index) => (
          <button
            key={member}
            className={`mes__pick ${mode === index ? 'mes__pick--on' : ''}`}
            onClick={() => onSetInput('HostMode', index)}
            title={`HostMode := ${member};`}
          >
            {member}
          </button>
        ))}
      </div>

      <h3>Requests</h3>
      <div className="mes__switches">
        {switchFor('HostScheduled', 'Scheduled', 'HostScheduled: the tool is in the production schedule.')}
        {switchFor('HostCarrierIn', 'Carrier in', 'HostCarrierIn: this carrier is expected, and may be processed.')}
        {switchFor('HostStartLot', 'Start lot', 'HostStartLot: a command, not a switch — the machine takes the rising edge.')}
        {switchFor('HostStopLot', 'Stop lot', 'HostStopLot: end the running lot early.')}
        <button className={`mes__switch ${resetting ? 'mes__switch--on' : ''}`} onClick={pressReset} title="ResetBtn: clear the fault once it is actually cleared.">
          <span className="mes__dot" />
          Reset
        </button>
      </div>

      <p className={`mes__permissive ${mes.permissive ? 'mes__permissive--ok' : ''}`}>
        {mes.permissive ? 'Tool will accept a lot.' : 'Tool will not start a lot.'}
      </p>
      {!mes.permissive && mes.blocking.length > 0 && (
        <ul className="mes__blocking">
          {mes.blocking.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
