import type { CellConfig } from '../types'

export const loadPortDoorCell: CellConfig = {
  name: 'Load port door',
  scanPeriodMs: 10,
  substepMs: 1,
  tags: [
    { name: 'OpenBtn', type: 'BOOL', direction: 'input' },
    { name: 'Interlock', type: 'BOOL', direction: 'input' },
    { name: 'DoorOpenCmd', type: 'BOOL', direction: 'output' },
    { name: 'DoorPosition', type: 'REAL', direction: 'input' },
    { name: 'DoorOpenSensor', type: 'BOOL', direction: 'input' },
    { name: 'DoorClosedSensor', type: 'BOOL', direction: 'input' },
  ],
  mechanisms: [{ kind: 'pneumaticDoor', id: 'loadPortDoor', travelMs: 800 }],
}
