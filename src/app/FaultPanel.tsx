import type { PlantFault } from '../station'
import { isFaultActive, PLANT_FAULTS } from './faults'

export interface FaultPanelProps {
  readonly injections: readonly PlantFault[]
  readonly onInject: (fault: PlantFault) => void
  readonly onRepair: (tag: string) => void
}

/** The fault as the Cell sees it: a Tag, and what is wrong with it. */
const describe = (fault: PlantFault): string => {
  if (fault.kind === 'stuck-sensor') return `stuck-sensor ${fault.tag} := ${String(fault.value)}`
  if (fault.kind === 'slow-valve') return `slow-valve ${fault.tag} × ${fault.factor}`
  return `vacuum-leak ${fault.tag} ${fault.sccm} sccm`
}

/**
 * Break the plant by hand.
 *
 * This is the operator's fault table, not a debug hatch in the Program: a fault
 * here is a Mechanism's misbehaviour and the Program can only find out through
 * Tags, exactly as in the graded Cases. Repair fixes the machine — it does not
 * clear whatever alarm the Program latched about it.
 */
export function FaultPanel({ injections, onInject, onRepair }: FaultPanelProps) {
  return (
    <details className="faults">
      <summary className="faults__summary">
        Plant faults ({injections.length === 0 ? 'none in force' : `${injections.length} in force`})
      </summary>
      <p className="hint">
        A fault belongs to the machine, not to the Program. It holds until you repair it or Reset the Station, and the
        Program only ever finds out through Tags.
      </p>
      <ul className="faults__list">
        {PLANT_FAULTS.map((item) => {
          const active = isFaultActive(injections, item.fault)
          return (
            <li key={item.id} className={active ? 'faults__item faults__item--on' : 'faults__item'}>
              <div className="faults__text">
                <strong>{item.label}</strong>
                <span className="faults__note">{item.note}</span>
                <code>{describe(item.fault)}</code>
              </div>
              {active ? (
                <button onClick={() => onRepair(item.fault.tag)} title="Put the machine back together">
                  Repair
                </button>
              ) : (
                <button onClick={() => onInject(item.fault)} title="Break the machine here">
                  Inject
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
