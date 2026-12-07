import type { CameraPreset } from './cameras'

export interface RigPose {
  readonly position: readonly [number, number, number]
  readonly target: readonly [number, number, number]
}

export interface RigStep extends RigPose {
  readonly done: boolean
}

export interface Rig {
  /** Fly to a pose, taking control back from the user. */
  goTo(pose: RigPose): void
  /** The user grabbed the mouse: hand control over for good. */
  release(): void
  /** True while the rig is flying the camera. */
  isFlying(): boolean
  /**
   * One frame of travel, or `null` when the rig is not in charge. `null` means
   * "leave the camera alone", which is what lets an orbit or a zoom survive the
   * next frame.
   */
  step(dtMs: number, current: RigPose): RigStep | null
}

/** Close enough to the goal to stop: 4 mm, far below one pixel at these distances. */
const SETTLE = 0.004

/**
 * A camera that eases to a preset and then gets out of the way.
 *
 * The first version lerped toward the goal on every frame, unconditionally, so
 * an orbit only worked while the mouse was held down: on release the camera
 * drifted back to the preset within half a second. A view that will not let go
 * is worse than a hard cut.
 */
export function createRig(): Rig {
  let goal: RigPose | null = null

  return {
    goTo(pose: RigPose) {
      goal = { position: [...pose.position], target: [...pose.target] }
    },
    release() {
      goal = null
    },
    isFlying() {
      return goal !== null
    },
    step(dtMs: number, current: RigPose): RigStep | null {
      if (!goal) return null

      // Exponential approach: frame-rate independent, no overshoot, and the
      // same curve at 30 fps as at 144 fps.
      const alpha = 1 - Math.exp(-Math.max(dtMs, 0) / 160)
      const lerp = (from: number, to: number) => from + (to - from) * alpha
      const position: [number, number, number] = [
        lerp(current.position[0], goal.position[0]),
        lerp(current.position[1], goal.position[1]),
        lerp(current.position[2], goal.position[2]),
      ]
      const target: [number, number, number] = [
        lerp(current.target[0], goal.target[0]),
        lerp(current.target[1], goal.target[1]),
        lerp(current.target[2], goal.target[2]),
      ]

      const remaining = Math.hypot(
        position[0] - goal.position[0],
        position[1] - goal.position[1],
        position[2] - goal.position[2],
      )
      if (remaining < SETTLE) {
        // Land exactly on the preset and stop. Anything else leaves the camera
        // a fraction off, and the next preset change looks like a jump.
        const landed: RigStep = { position: goal.position, target: goal.target, done: true }
        goal = null
        return landed
      }
      return { position, target, done: false }
    },
  }
}

export function poseOf(preset: CameraPreset): RigPose {
  return { position: preset.position, target: preset.target }
}
