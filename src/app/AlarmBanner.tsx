import { activeAlarms, formatSimTime, type ScadaState } from './scada'

/**
 * The alarm banner over the Cell: always there, so the operator never has to
 * open a tab to learn the tool is in trouble. It shows the loudest alarm, how
 * many are waiting, and the one button that matters — acknowledge.
 */
export function AlarmBanner({ scada, onAck }: { readonly scada: ScadaState; readonly onAck: (id: string) => void }) {
  const active = activeAlarms(scada)
  const unacked = active.filter((instance) => !instance.acknowledged)

  if (active.length === 0) {
    return (
      <div className="banner banner--quiet" data-alarm-count="0">
        <span className="banner__lamp" />
        <span className="banner__text">No active alarms</span>
      </div>
    )
  }

  const top = unacked[0] ?? active[0]
  const priority = top.definition.priority
  const since = top.sinceMs
  return (
    <div
      className={`banner banner--${priority} ${unacked.length > 0 ? 'banner--unacked' : 'banner--acked'}`}
      data-alarm-count={active.length}
      data-unacked-count={unacked.length}
    >
      <span className="banner__lamp" />
      <span className="banner__priority">{priority.toUpperCase()}</span>
      <span className="banner__text">
        <strong>{top.definition.tag}</strong> {top.definition.message}
      </span>
      <span className="banner__count">
        {active.length} active
        {unacked.length > 0 ? ` · ${unacked.length} unacknowledged` : ' · all acknowledged'}
        {since === null ? '' : ` · ${formatSimTime(since)} sim`}
      </span>
      {unacked.length > 0 && (
        <button className="banner__ack" onClick={() => onAck(unacked.length === 1 ? top.definition.id : 'ALL')}>
          Acknowledge
        </button>
      )}
    </div>
  )
}
