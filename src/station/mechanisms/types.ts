import type { TagValue } from '../types'

export interface MechanismIo {
  read(name: string): TagValue | undefined
  write(name: string, value: TagValue): void
}

export interface Mechanism {
  reset(): void
  step(dtMs: number, io: MechanismIo): void
}

export interface MechanismConfig {
  readonly kind: string
  readonly id: string
  readonly [key: string]: unknown
}
