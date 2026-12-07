# The Cell's kit, materials and cameras

## Why geometry is data

`src/app/scene/parts.ts` builds the Cell as a list of parts — box, cylinder or
plane, a position, a material id. The renderer walks that list. Nothing is
positioned in JSX.

That is not tidiness. This project was built in an environment with no WebGL at
all, so the only way to check the thing was correct was to check the *numbers*:

| Question | Answered by |
|---|---|
| Is the FOUP 300 mm? Is the shelf at an ergonomic height? | `dimensions.ts` + `scene.test.ts` |
| Does the door clear the aperture it covers? | door travel vs aperture height test |
| Is any part built outside the room? | `outsideEnvelope()` over every part |
| Is the aperture a real hole? | face panels must not overlap the opening |
| Will it draw in a frame budget? | `estimateTriangles()` under 12 000 |
| Do the camera presets respect the orbit limits? | `orbitDistance()` in [1.4, 6] m |

Every one of those is a test that fails in CI, not a screenshot someone has to
remember to look at.

## The drawing

```sh
npm run draw:cell   # → docs/cell-drawing.svg
```

Two elevations, dimensioned, generated from the same part list the renderer
uses (front and side, depth-sorted so the nearest part draws last). This exists
because a drawing can be inspected without a GPU — and it earned its keep
immediately: it showed the front panel was *solid behind the door*, so opening
the door would have revealed sheet metal rather than the port interior. The face
is now four panels around the aperture, with a dark recess behind it.

## Materials

One library, `materials.ts`, and every part names an entry from it. There is no
per-mesh colour anywhere in the scene. That keeps the palette reviewable, makes
"which parts are brushed stainless?" a grep, and stops a new part from quietly
inventing a shade.

Rules the tests enforce: the polycarbonate window is the only transparent
material and it is glassy (roughness < 0.15); brushed and anodised metals are
metal (metalness > 0.8, roughness < 0.4).

## Lighting

ACES filmic tone mapping at exposure 1.05, a directional key light casting the
shadow, and an environment built from `Lightformer` rectangles rather than a
downloaded HDR. No asset is fetched at runtime: the scene has to work offline,
and a texture pulled from a CDN is a dependency invisible in the repository.

Contact shadows sit under the tool at half opacity, which is what stops the Cell
looking like it is hovering over its floor.

## Cameras

Three presets, each with a job rather than a position: **Operator** at standing
eye height in front of the load port, **Maintenance** on the EFEM side where the
robot and aligner are, **Overview** high and back for judging a sequence. Keys
1/2/3 and the buttons in the corner. The camera eases rather than teleports —
a jump between views loses the viewer's sense of which side of the tool they are
on — and `L` toggles the Tag labels floating beside each Mechanism.

The presets are data with a test: eye heights are plausible, and every one sits
inside the OrbitControls distance limits, so no preset can hand the user a view
they cannot orbit out of.

## Motion, and the 1 kHz / 60 Hz problem

The Station steps mechanisms at 1 ms of Sim Time and posts a Snapshot about 30
times a second. The screen refreshes 60 times a second. Copying the Snapshot
straight into the scene therefore steps visibly, and a door at 800 mm of travel
looks like a slideshow.

So the renderer *follows* the truth: `smoothing.ts` eases the drawn value toward
the latest Snapshot with a 45 ms time constant, frame-rate independent, never
overshooting. The door is a single group translated in `useFrame` — no React
state changes per frame, so a moving Mechanism costs nothing but one matrix.

It is display only. `DoorPosition` in the Tag table, the Autograder and the Scan
history all read the Station's value; no smoothed value ever travels back.

## Honest limits

- **Frame rate is unverified.** "Holds 60 fps on a mid-range laptop" is the
  ticket's requirement and this environment has no GPU, so it cannot be checked
  here. What is checked is the thing that usually causes the miss: a part count
  and triangle budget test, one shared draw call per part, and a single shadow
  map. If it does stutter, the first thing to drop is the 1024² directional
  shadow map.
- **Materials are plausible, not measured.** They are a matte painted panel, a
  brushed stainless, anodised extrusion and polycarbonate, tuned by eye from
  published fab photographs. No vendor finish was sampled.
- **Dimensions are approximate.** FOUP envelope and load-port shelf height follow
  SEMI E47.1 / E15.1 figures to a few millimetres; the frame, panel and trunking
  dimensions are a plausible 300 mm tool, not a specific vendor's drawing.
