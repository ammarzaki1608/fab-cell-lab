/**
 * The Station runs at 1 kHz of Sim Time and posts a Snapshot about 30 times a
 * second. The screen refreshes 60 times a second, so a value copied straight
 * from the Snapshot steps visibly. This eases the drawn value toward the truth.
 *
 * It is display only: the Snapshot is always the fact. Nothing in the Station
 * or the Autograder ever reads a smoothed value.
 */
export function smoothTowards(current: number, target: number, dtMs: number, tauMs = 45): number {
  if (dtMs <= 0) return current
  if (Math.abs(target - current) < 1e-5) return target
  const alpha = 1 - Math.exp(-dtMs / Math.max(tauMs, 1))
  return current + (target - current) * alpha
}

/** A renderer-side follower for one value, so no React state churns per frame. */
export interface Follower {
  value: number
  set(target: number): void
  read(dtMs: number): number
}

export function createFollower(initial = 0, tauMs = 45): Follower {
  let target = initial
  const follower: Follower = {
    value: initial,
    set(next: number) {
      target = next
    },
    read(dtMs: number) {
      follower.value = smoothTowards(follower.value, target, dtMs, tauMs)
      return follower.value
    },
  }
  return follower
}
