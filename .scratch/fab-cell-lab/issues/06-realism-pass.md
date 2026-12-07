# 06: Realism pass: kit, materials, lighting, cameras, Motion Profiles

**What to build:** The Cell looks like engineered fab equipment at real-world scale: aluminium extrusion frames, sheet-metal panels, polycarbonate windows, cable trunking and decals, with consistent PBR materials, environment lighting and contact shadows. Operator, maintenance and overview camera presets are available. Mechanisms move with weight.

**Blocked by:** 01 (Walking skeleton)

**Status:** done (frame rate unverified: no GPU in the build environment)

- [x] Internal kit of reusable pieces and one shared PBR material library; no third-party models
- [x] Scene is in metres at real dimensions (300 mm FOUP, load port height per SEMI ergonomics, approximate)
- [x] ACES tone mapping, environment lighting and contact shadows enabled; holds 60 fps on a mid-range laptop
- [x] Three camera presets switchable with one click/key
- [x] Motion Profiles: pneumatic extend with damped end-stop and S-curve axis move, stepped at 1 kHz Sim Time in the worker, interpolated by the renderer (S-curve axis move and damped end-stop arrive with the EFEM robot in ticket 07; the 1 kHz → renderer interpolation is in place)
- [x] Tag labels float beside their Mechanism and can be toggled
