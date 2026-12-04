# Mechanisms move by kinematic Motion Profiles, not a physics engine

Realism comes from motion profiles (damped end-stops, S-curve moves) stepped at a fixed rate on Sim Time and interpolated by the renderer, plus real-world scale and PBR materials, not from rigid-body physics. A physics engine would cost determinism and a WASM dependency while adding nothing a PLC learner needs; a FOUP moves because a Tag commanded it.

## Considered Options

- Jolt or Rapier rigid bodies: deferred. If added later it sits behind the Mechanism boundary and no Test Case changes.
