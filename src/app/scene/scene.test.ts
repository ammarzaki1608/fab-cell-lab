import { describe, expect, it } from 'vitest'
import { CAMERA_PRESETS, findPreset, orbitDistance, standoff } from './cameras'
import { createRig, poseOf } from './cameraRig'
import { CELL, CELL_ENVELOPE, FOUP, LOAD_PORT, OHT } from './dimensions'
import { materialIds, MATERIALS, type MaterialDef } from './materials'
import { buildCell, buildOht, estimateTriangles, floorGrid, MOVING_PART_IDS, ohtPlacement, outsideEnvelope, splitMoving, type Part } from './parts'
import { createFollower, smoothTowards } from './smoothing'

describe('Dimensions are real-world, not eyeballed', () => {
  it('a FOUP is 300 mm wide because SEMI says so', () => {
    expect(FOUP.width).toBe(0.3)
    expect(FOUP.depth).toBeGreaterThan(0.3)
    expect(FOUP.height).toBeGreaterThan(FOUP.depth)
  })

  it('the load port shelf sits at an ergonomic height', () => {
    // SEMI E15.1 ports land around 900 mm: reachable standing, not a crouch.
    expect(LOAD_PORT.shelfHeight).toBeGreaterThanOrEqual(0.85)
    expect(LOAD_PORT.shelfHeight).toBeLessThanOrEqual(0.95)
  })

  it('the door clears the aperture it covers when it opens', () => {
    expect(LOAD_PORT.doorWidth).toBeGreaterThan(LOAD_PORT.apertureWidth)
    expect(LOAD_PORT.doorHeight).toBeGreaterThan(LOAD_PORT.apertureHeight)
    expect(LOAD_PORT.doorTravel).toBeGreaterThanOrEqual(LOAD_PORT.apertureHeight)
  })

  it('the aperture is FOUP-door sized', () => {
    expect(LOAD_PORT.apertureWidth).toBeGreaterThan(FOUP.width * 0.8)
    expect(LOAD_PORT.apertureWidth).toBeLessThan(FOUP.width * 1.4)
  })

  it('the frame is a 60 mm extrusion at a believable tool height', () => {
    expect(CELL.profile).toBe(0.06)
    expect(CELL.height).toBeGreaterThanOrEqual(1.9)
    expect(CELL.height).toBeLessThanOrEqual(2.4)
  })
})

describe('The kit: geometry as data', () => {
  it('gives every part a unique id', () => {
    const { parts } = buildCell()
    const ids = parts.map((part) => part.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('only uses materials from the shared library', () => {
    const { parts } = buildCell()
    for (const part of parts) expect(materialIds).toContain(part.material)
  })

  it('keeps every part inside the room', () => {
    for (const part of [...buildCell().parts, ...floorGrid()]) {
      expect(outsideEnvelope(part), `${part.id} is outside the Cell envelope`).toBe(false)
    }
  })

  it('builds the Cell to the declared dimensions', () => {
    const { parts } = buildCell()
    const post = parts.find((part) => part.id === 'post-0')!
    const rail = parts.find((part) => part.id === 'rail-front')!
    expect(post.shape.kind === 'box' && post.shape.size[0]).toBe(CELL.profile)
    expect(rail.position[1] + CELL.profile / 2).toBeCloseTo(CELL.height, 5)
  })

  it('moves the door by exactly the travel distance, and only in Y', () => {
    const shut = buildCell({ doorOpen: 0 }).parts.find((part) => part.id === 'door')!
    const open = buildCell({ doorOpen: 1 }).parts.find((part) => part.id === 'door')!

    expect(shut.position[1] - open.position[1]).toBeCloseTo(LOAD_PORT.doorTravel, 6)
    expect(open.position[0]).toBeCloseTo(shut.position[0], 6)
    expect(open.position[2]).toBeCloseTo(shut.position[2], 6)
  })

  it('drops the door below the shelf, so the aperture is actually clear', () => {
    const open = buildCell({ doorOpen: 1 }).parts.find((part) => part.id === 'door')!
    const doorTop = open.position[1] + LOAD_PORT.doorHeight / 2
    expect(doorTop).toBeLessThanOrEqual(LOAD_PORT.shelfHeight + LOAD_PORT.apertureHeight / 2)
  })

  it('stays inside a triangle budget a mid-range laptop can draw', () => {
    // 60 fps with shadows is a fill-rate and draw-call problem long before it is
    // a triangle problem, but an unbounded kit is how scenes rot.
    const { parts } = buildCell()
    expect(estimateTriangles(parts)).toBeLessThan(12_000)
    expect(parts.length).toBeLessThan(90)
  })

  it('puts a label beside every Mechanism the learner can drive, inside the room', () => {
    const { labels } = buildCell()
    expect(labels.map((label) => label.text)).toEqual([
      'OpenBtn',
      'DoorOpenCmd',
      'DoorPosition',
      'RobotStationCmd',
      'VacuumOk',
      'AlignerDone',
      'SlitValveCmd',
      'CarrierPresent',
      'COMPT',
      // The vehicle's own label comes last: fab infrastructure, not the tool.
      'VehiclePosition',
    ])
    for (const label of labels) {
      if (label.ambient) continue
      const [x, y, z] = label.anchor
      expect(x).toBeGreaterThanOrEqual(CELL_ENVELOPE.minX)
      expect(x).toBeLessThanOrEqual(CELL_ENVELOPE.maxX)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(CELL_ENVELOPE.maxY + 0.1)
      expect(z).toBeGreaterThanOrEqual(CELL_ENVELOPE.minZ)
      expect(z).toBeLessThanOrEqual(CELL_ENVELOPE.maxZ)
    }
  })

  it('prints decals as text rather than modelling letters', () => {
    const decals = buildCell().parts.filter((part) => part.text !== undefined)
    expect(decals.map((part) => part.text)).toContain('LOAD PORT 1')
    for (const decal of decals) expect(decal.shape.kind).toBe('plane')
  })

  it('lays the floor out on 600 mm raised-floor tiles', () => {
    const grid = floorGrid()
    expect(grid.length).toBe(2 * (2 * 4 + 1))
    const xs = grid.filter((part) => part.id.startsWith('grid-z')).map((part) => part.position[0])
    // 600 mm tiles, so the lines are 0.6 m apart and pass through the origin.
    expect(xs.slice(0, 3).map((x) => Number(x.toFixed(2)))).toEqual([-2.4, -1.8, -1.2])
  })

  it('exposes the parts a Mechanism needs without naming them twice', () => {
    const parts = buildCell().parts
    const ids = new Set(parts.map((part) => part.id))
    for (const id of ['door', 'port-shelf', 'window', 'beacon']) expect(ids.has(id)).toBe(true)
  })
})

describe('Materials', () => {
  it('every material is a complete PBR definition', () => {
    for (const [name, material] of Object.entries(MATERIALS as Record<string, MaterialDef>)) {
      expect(material.color, name).toMatch(/^#[0-9a-f]{6}$/i)
      expect(material.metalness, name).toBeGreaterThanOrEqual(0)
      expect(material.metalness, name).toBeLessThanOrEqual(1)
      expect(material.roughness, name).toBeGreaterThanOrEqual(0)
      expect(material.roughness, name).toBeLessThanOrEqual(1)
    }
  })

  it('makes the window and the carrier the see-through materials, and both are glassy', () => {
    const palette = MATERIALS as Record<string, MaterialDef>
    const transparent = Object.entries(palette).filter(([, material]) => material.transparent)
    // The carrier belongs on this list: a real FOUP is moulded polycarbonate, and
    // Lab 4 draws the wafers inside it. Opaque, the Lab would be unreadable.
    expect(transparent.map(([name]) => name)).toEqual(['polycarbonate', 'foupShell'])
    expect(MATERIALS.polycarbonate.opacity).toBeLessThan(0.35)
    expect(MATERIALS.polycarbonate.roughness).toBeLessThan(0.15)
    expect(MATERIALS.foupShell.opacity).toBeGreaterThan(0.2)
    expect(MATERIALS.foupShell.opacity).toBeLessThan(0.5)
  })

  it('keeps metal metal: brushed and anodised parts are not rough', () => {
    for (const id of ['frameProfile', 'stainless', 'doorPlate'] as const) {
      expect(MATERIALS[id].metalness).toBeGreaterThan(0.8)
      expect(MATERIALS[id].roughness).toBeLessThan(0.4)
    }
  })
})

describe('Camera presets', () => {
  it('offers operator, maintenance and overview', () => {
    expect(CAMERA_PRESETS.map((preset) => preset.id)).toEqual(['operator', 'maintenance', 'overview'])
  })

  it('puts the operator at standing eye height, in front of the tool', () => {
    const operator = findPreset('operator')
    expect(operator.position[1]).toBeGreaterThan(1.5)
    expect(operator.position[1]).toBeLessThan(1.75)
    expect(operator.position[2]).toBeGreaterThan(0)
  })

  it('keeps every view within the orbit limits and pointed inside the Cell', () => {
    for (const preset of CAMERA_PRESETS) {
      expect(orbitDistance(preset)).toBeGreaterThanOrEqual(1.4)
      expect(orbitDistance(preset)).toBeLessThanOrEqual(6)
      const [x, y, z] = preset.target
      expect(Math.abs(x)).toBeLessThanOrEqual(0.9)
      expect(y).toBeGreaterThan(0.5)
      expect(y).toBeLessThan(1.9)
      expect(Math.abs(z)).toBeLessThanOrEqual(0.6)
    }
  })

  it('gives every view a reason to exist, and a distinct one', () => {
    const purposes = new Set(CAMERA_PRESETS.map((preset) => preset.purpose))
    expect(purposes.size).toBe(CAMERA_PRESETS.length)
    for (const preset of CAMERA_PRESETS) expect(preset.purpose.length).toBeGreaterThan(20)
  })

  it('stands far enough back that a view is of the tool, not of one panel', () => {
    // The maintenance view was 1.4 m from the Cell on paper, but framed a blank
    // side panel: it was too close for the wide end of its subject.
    for (const preset of CAMERA_PRESETS) {
      expect(standoff(preset), `${preset.id} is a close-up`).toBeGreaterThanOrEqual(1.4)
    }
  })

  it('parks the vehicle at the far end and stops it over the port at position 1', () => {
    const parked = ohtPlacement({ vehiclePosition: 0 })
    expect(parked.vehicleX).toBe(OHT.parkX)
    const overPort = ohtPlacement({ vehiclePosition: 1 })
    // Over the port means over the carrier's shelf: x = 0, where the shelf is.
    expect(overPort.vehicleX).toBe(0)
    // Halfway is halfway, and it never overshoots a tag value that has been
    // clamped by the Spatial view.
    expect(ohtPlacement({ vehiclePosition: 0.5 }).vehicleX).toBe((OHT.parkX + 0) / 2)
    expect(ohtPlacement({ vehiclePosition: 2 }).vehicleX).toBe(0)
    expect(ohtPlacement({ vehiclePosition: -1 }).vehicleX).toBe(OHT.parkX)
  })

  it('sets the FOUP down exactly on the shelf, not near it', () => {
    // The whole point of the model: at hoist 1 the carrier stands on the port
    // shelf. A metre out here is a carrier dropped on the floor.
    const down = buildCell({ hoistPosition: 1, carrierOnVehicle: true })
    const foup = down.parts.find((part) => part.id === 'foup-on-vehicle')!
    const bottom = foup.position[1] - FOUP.height / 2
    expect(bottom).toBeCloseTo(LOAD_PORT.shelfHeight, 6)
    // And fully up it is clear of the shelf by a safe margin.
    const up = buildCell({ hoistPosition: 0, carrierOnVehicle: true })
    const raised = up.parts.find((part) => part.id === 'foup-on-vehicle')!
    expect(raised.position[1] - FOUP.height / 2).toBeGreaterThan(LOAD_PORT.shelfHeight + 0.4)
  })

  it('shows a carrier only where one actually is', () => {
    const empty = buildCell()
    expect(empty.parts.some((part) => part.id.startsWith('foup-'))).toBe(false)

    const onPort = buildCell({ carrierOnPort: true })
    expect(onPort.parts.some((part) => part.id === 'foup-on-port')).toBe(true)
    expect(onPort.parts.some((part) => part.id === 'foup-on-vehicle')).toBe(false)

    const onVehicle = buildCell({ carrierOnVehicle: true })
    expect(onVehicle.parts.some((part) => part.id === 'foup-on-vehicle')).toBe(true)
    expect(onVehicle.parts.some((part) => part.id === 'foup-on-port')).toBe(false)

    // A handoff can have both: one on the port, one still on the hoist.
    const both = buildCell({ carrierOnPort: true, carrierOnVehicle: true })
    expect(both.parts.filter((part) => part.id.startsWith('foup-on-')).length).toBe(2)
  })

  it('lets the fab infrastructure past the Cell envelope but not below the floor', () => {
    const { parts } = buildCell({ vehiclePosition: 0.5, hoistPosition: 0.4, carrierOnVehicle: true })
    const ambient = parts.filter((part) => part.ambient)
    expect(ambient.map((part) => part.id)).toEqual(
      expect.arrayContaining(['oht-rail-left', 'oht-body', 'oht-cable', 'oht-gripper']),
    )
    for (const part of ambient) {
      expect(part.position[1]).toBeGreaterThan(0)
      expect(part.position[1]).toBeLessThan(CELL_ENVELOPE.maxY + 0.5)
    }
    // Everything that is part of the tool still fits inside it.
    for (const part of parts) {
      if (part.ambient) continue
      expect(outsideEnvelope(part), part.id).toBe(false)
    }
  })

  it('keeps the whole kit inside a triangle budget a phone can draw', () => {
    const scene = buildCell({ doorOpen: 1, vehiclePosition: 1, hoistPosition: 1, carrierOnPort: true, carrierOnVehicle: true })
    expect(estimateTriangles(scene.parts)).toBeLessThan(3000)
  })

  it('keeps fab-infrastructure labels over the rail, not floating in space', () => {
    for (const vehiclePosition of [0, 0.5, 1]) {
      const { labels } = buildCell({ vehiclePosition })
      const label = labels.find((candidate) => candidate.id === 'label-oht')!
      expect(label.ambient).toBe(true)
      expect(label.anchor[0]).toBeGreaterThanOrEqual(OHT.railFromX)
      expect(label.anchor[0]).toBeLessThanOrEqual(OHT.railToX)
    }
  })

  it('throws on an unknown preset rather than showing a black screen', () => {
    // @ts-expect-error deliberately wrong id
    expect(() => findPreset('nope')).toThrow(/Unknown camera preset/)
  })
})

describe('Renderer-side smoothing', () => {
  it('does not move at all without time passing', () => {
    expect(smoothTowards(0, 1, 0)).toBe(0)
  })

  it('never overshoots the truth', () => {
    let value = 0
    for (let index = 0; index < 200; index += 1) {
      value = smoothTowards(value, 1, 16)
      expect(value).toBeLessThanOrEqual(1)
      expect(value).toBeGreaterThanOrEqual(0)
    }
  })

  it('converges in about five time constants', () => {
    let value = 0
    for (let index = 0; index < 100; index += 1) value = smoothTowards(value, 1, 10, 50)
    expect(value).toBeGreaterThan(0.99)
  })

  it('is monotone: an easing value never reverses', () => {
    let value = 0
    let previous = 0
    for (let index = 0; index < 40; index += 1) {
      value = smoothTowards(value, 1, 16, 45)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })

  it('snaps when the difference is below a pixel of interest', () => {
    expect(smoothTowards(0.5, 0.5000001, 16)).toBe(0.5000001)
  })

  it('follows a target that changes between frames, as a door reversing does', () => {
    const follower = createFollower(0)
    follower.set(1)
    for (let index = 0; index < 10; index += 1) follower.read(16)
    const halfway = follower.value
    follower.set(0)
    for (let index = 0; index < 10; index += 1) follower.read(16)
    expect(halfway).toBeGreaterThan(0.5)
    expect(follower.value).toBeLessThan(halfway)
  })
})

describe('The scene is built from data the Station owns', () => {
  it('draws a closed door as a part that covers the aperture', () => {
    const door = buildCell({ doorOpen: 0 }).parts.find((part) => part.id === 'door') as Part
    const apertureTop = LOAD_PORT.shelfHeight + LOAD_PORT.apertureHeight
    expect(door.position[1] + LOAD_PORT.doorHeight / 2).toBeGreaterThanOrEqual(LOAD_PORT.shelfHeight)
    expect(door.position[1] - LOAD_PORT.doorHeight / 2).toBeLessThanOrEqual(apertureTop)
  })
})

describe('The aperture is a hole, not a painted rectangle', () => {
  it('leaves no face panel across the opening the door covers', () => {
    // Found by drawing the elevation: a single face slab stayed solid behind the
    // door, so opening it revealed sheet metal instead of the port interior.
    const aperture = {
      x: [-LOAD_PORT.apertureWidth / 2, LOAD_PORT.apertureWidth / 2],
      y: [LOAD_PORT.shelfHeight, LOAD_PORT.shelfHeight + LOAD_PORT.apertureHeight],
    }
    const facePanels = buildCell().parts.filter((part) => part.id.startsWith('face-') && part.shape.kind === 'box')

    expect(facePanels.length).toBeGreaterThan(3)
    for (const panel of facePanels) {
      if (panel.shape.kind !== 'box') continue
      const [w, h] = panel.shape.size
      const overlapsX =
        panel.position[0] - w / 2 < aperture.x[1] - 0.001 && panel.position[0] + w / 2 > aperture.x[0] + 0.001
      const overlapsY =
        panel.position[1] - h / 2 < aperture.y[1] - 0.001 && panel.position[1] + h / 2 > aperture.y[0] + 0.001
      expect(overlapsX && overlapsY, `${panel.id} still covers the aperture`).toBe(false)
    }
  })

  it('puts something dark behind the aperture, so an open door shows the port', () => {
    const interior = buildCell().parts.find((part) => part.id === 'port-interior')
    expect(interior?.material).toBe('rubber')
  })

  it('the four face panels fit the 60 mm profile they sit in', () => {
    const panels = buildCell().parts.filter((part) => part.id.startsWith('face-') && part.id.includes('aperture'))
    const widest = Math.max(...panels.map((panel) => (panel.shape.kind === 'box' ? panel.shape.size[0] : 0)))
    expect(widest).toBeLessThanOrEqual(CELL.width - 2 * CELL.profile + 0.001)
  })
})

describe('Moving parts are separated from the kit', () => {
  it('moves only the door and its seal', () => {
    const { moving, fixed } = splitMoving(buildCell().parts)
    expect(moving.map((part) => part.id).sort()).toEqual([...MOVING_PART_IDS].sort())
    expect(fixed.length).toBeGreaterThan(30)
  })

  it('keeps total part counts stable between shut and open, so nothing is rebuilt', () => {
    expect(buildCell({ doorOpen: 1 }).parts.length).toBe(buildCell({ doorOpen: 0 }).parts.length)
  })
})

describe('Camera rig: it eases to a preset, then lets go', () => {
  const home = { position: [2.4, 2.9, 2.6] as const, target: [0, 0.9, 0] as const }
  const origin = { position: [0, 0, 0] as const, target: [0, 0, 0] as const }

  it('flies toward the goal and lands exactly on it', () => {
    const rig = createRig()
    rig.goTo(home)
    let pose: { position: readonly [number, number, number]; target: readonly [number, number, number] } = origin
    let step = null as ReturnType<typeof rig.step>
    for (let index = 0; index < 200; index += 1) {
      step = rig.step(16, pose)
      if (!step) break
      pose = step
      if (step.done) break
    }
    expect(step?.done).toBe(true)
    expect(pose.position).toEqual([2.4, 2.9, 2.6])
  })

  it('gives up control once it has arrived, so an orbit survives', () => {
    // The bug the user hit: the rig kept pulling the camera home after release,
    // so a drag worked only while the mouse was held down.
    const rig = createRig()
    rig.goTo(origin)
    let pose = { position: [0.2, 0.2, 0.2] as const, target: [0, 0, 0] as const }
    for (let index = 0; index < 300; index += 1) {
      const step = rig.step(16, pose)
      if (!step) break
      pose = { position: step.position, target: step.target } as never
    }

    expect(rig.isFlying()).toBe(false)
    expect(rig.step(16, pose)).toBeNull()
  })

  it('lets go the instant the user touches the mouse, mid-flight', () => {
    const rig = createRig()
    rig.goTo(home)
    const first = rig.step(16, origin)
    expect(first).not.toBeNull()
    rig.release()
    expect(rig.isFlying()).toBe(false)
    expect(rig.step(16, { position: first!.position, target: first!.target })).toBeNull()
  })

  it('takes control back when a preset is chosen again', () => {
    const rig = createRig()
    rig.goTo(home)
    rig.release()
    expect(rig.step(16, origin)).toBeNull()
    rig.goTo(home)
    expect(rig.step(16, origin)).not.toBeNull()
  })

  it('moves the same distance in a second whether the screen runs at 30 or 144 fps', () => {
    const travel = (fps: number) => {
      const rig = createRig()
      rig.goTo(home)
      let pose = { position: [0, 0, 0] as const, target: [0, 0, 0] as const }
      for (let index = 0; index < fps; index += 1) {
        const step = rig.step(1000 / fps, pose)
        if (!step) break
        pose = { position: step.position, target: step.target } as never
      }
      return Math.hypot(pose.position[0] - 2.4, pose.position[1] - 2.9, pose.position[2] - 2.6)
    }
    expect(Math.abs(travel(30) - travel(144))).toBeLessThan(0.05)
  })

  it('never overshoots, and never reverses direction', () => {
    const rig = createRig()
    rig.goTo(home)
    let pose = { position: [0, 0, 0] as const, target: [0, 0, 0] as const }
    let previous = Math.hypot(...(home.position as unknown as [number, number, number]))
    for (let index = 0; index < 120; index += 1) {
      const step = rig.step(16, pose)
      if (!step) break
      pose = { position: step.position, target: step.target } as never
      const remaining = Math.hypot(pose.position[0] - 2.4, pose.position[1] - 2.9, pose.position[2] - 2.6)
      expect(remaining).toBeLessThanOrEqual(previous + 1e-9)
      previous = remaining
    }
  })

  it('a preset pose survives being handed to the rig: no shared mutable arrays', () => {
    const preset = findPreset('operator')
    const pose = poseOf(preset)
    const rig = createRig()
    rig.goTo(pose)
    rig.step(16, { position: [9, 9, 9], target: [9, 9, 9] })
    expect(preset.position).toEqual([1.25, 1.62, 2.05])
  })
})

describe('The load port sequence: dock and clamp as data', () => {
  const byId = (parts: readonly Part[], id: string): Part => {
    const found = parts.find((part) => part.id === id)
    if (!found) throw new Error(`no part '${id}'`)
    return found
  }

  it('carries the carrier into the tool when the dock extends, stroke and all', () => {
    const out = buildCell({ carrierOnPort: true, dockPosition: 0 })
    const docked = buildCell({ carrierOnPort: true, dockPosition: 1 })
    const shelfOut = byId(out.parts, 'port-shelf')
    const shelfIn = byId(docked.parts, 'port-shelf')
    const foupOut = byId(out.parts, 'foup-on-port')
    const foupIn = byId(docked.parts, 'foup-on-port')

    // The stroke goes into the tool, which is -Z from the operator.
    expect(shelfOut.position[2] - shelfIn.position[2]).toBeCloseTo(LOAD_PORT.dockTravel, 6)
    // The carrier rides the plate: same shift, same height. A FOUP that slid
    // into the wall while the shelf stayed put would be the visible bug.
    expect(foupOut.position[2] - foupIn.position[2]).toBeCloseTo(LOAD_PORT.dockTravel, 6)
    expect(foupIn.position[1]).toBeCloseTo(foupOut.position[1], 6)
    // Half a stroke is half the stroke: the position Tag is continuous.
    const half = buildCell({ carrierOnPort: true, dockPosition: 0.5 })
    expect(byId(half.parts, 'port-shelf').position[2]).toBeCloseTo(
      (shelfOut.position[2] + shelfIn.position[2]) / 2,
      6,
    )
  })

  it('moves the rails and the bracket with the plate, not just the shelf', () => {
    const out = buildCell({ dockPosition: 0 })
    const docked = buildCell({ dockPosition: 1 })
    for (const id of ['port-rail-left', 'port-rail-right', 'port-bracket']) {
      expect(byId(out.parts, id).position[2] - byId(docked.parts, id).position[2]).toBeCloseTo(
        LOAD_PORT.dockTravel,
        6,
      )
    }
    // The door plate stays on the wall: it is what the carrier seals against.
    expect(byId(out.parts, 'door').position[2]).toBe(byId(docked.parts, 'door').position[2])
  })

  it('closes the clamp pins on the carrier base and clears them when open', () => {
    const open = buildCell({ carrierOnPort: true, clampPosition: 0 })
    const closed = buildCell({ carrierOnPort: true, clampPosition: 1 })
    const leftOpen = byId(open.parts, 'clamp-pin-left')
    const rightOpen = byId(open.parts, 'clamp-pin-right')
    const leftClosed = byId(closed.parts, 'clamp-pin-left')
    const rightClosed = byId(closed.parts, 'clamp-pin-right')

    const gapOpen = rightOpen.position[0] - leftOpen.position[0]
    const gapClosed = rightClosed.position[0] - leftClosed.position[0]
    expect(gapOpen - gapClosed).toBeCloseTo(2 * LOAD_PORT.clampTravel, 6)
    // Closed, the pins' inner faces touch the FOUP's base flange exactly: a pin
    // that stopped short would clamp nothing, one that went further would pass
    // through the carrier.
    expect(rightClosed.position[0] - LOAD_PORT.clampPinSize / 2).toBeCloseTo(FOUP.width / 2, 6)
    expect(leftClosed.position[0] + LOAD_PORT.clampPinSize / 2).toBeCloseTo(-FOUP.width / 2, 6)
    // Open, they are clear of it: a pin inside the carrier's envelope at rest
    // would mean the carrier cannot be set down at all.
    expect(gapOpen).toBeGreaterThan(FOUP.width + 0.04)
    for (const pin of [leftOpen, rightOpen, leftClosed, rightClosed]) {
      expect(pin.position[1]).toBeGreaterThan(LOAD_PORT.shelfHeight - 0.05)
      expect(pin.position[1]).toBeLessThan(LOAD_PORT.shelfHeight + 0.06)
    }
  })

  it('keeps only the frame-animated door out of the kit, and nothing else', () => {
    // The door is translated by the renderer (it is fast and needs the extra
    // smoothing); the dock plate and clamp pins are placed from their Tags, so
    // they stay in the kit. This asserts the split rather than the mechanism.
    const { moving, fixed } = splitMoving(buildCell({ carrierOnPort: true }).parts)
    expect(moving.map((part) => part.id).sort()).toEqual(['door', 'door-seal'])
    for (const id of ['port-shelf', 'clamp-pin-left', 'clamp-pin-right', 'foup-on-port']) {
      expect(fixed.map((part) => part.id)).toContain(id)
    }
  })
})

describe('Lab 4: the wafers are in the carrier, and the map only lights them', () => {
  const byId = (parts: readonly Part[], id: string): Part => {
    const found = parts.find((part) => part.id === id)
    if (!found) throw new Error(`no part '${id}'`)
    return found
  }
  const wafers = (parts: readonly Part[]): Part[] => parts.filter((part) => part.id.startsWith('wafer-'))
  const sparse = { slots: [1, 7, 13, 25], skewed: null } as const

  it('draws one disc per wafer in the carrier, whatever the map says', () => {
    const unmapped = buildCell({ carrierOnPort: true, foup: sparse })
    const mapped = buildCell({ carrierOnPort: true, foup: sparse, mapDone: true, slotMap: [true, false, false, false, false, false, true, false, false, false, false, false, true, false, false, false, false, false, false, false, false, false, false, false, true] })
    // The sensor never created the wafers: both scenes hold four of them.
    expect(wafers(unmapped.parts).map((part) => part.id)).toEqual(['wafer-1', 'wafer-7', 'wafer-13', 'wafer-25'])
    expect(wafers(mapped.parts).map((part) => part.id)).toEqual(['wafer-1', 'wafer-7', 'wafer-13', 'wafer-25'])
  })

  it('lights a wafer only where the Program recorded one', () => {
    // The Program missed slot 7 and invented slot 8: the drawing must follow the
    // map, because the learner debugs the map by looking at the carrier.
    const slotMap = Array.from({ length: 25 }, (_, index) => [0, 6, 12, 24].includes(index) && index !== 6)
    slotMap[7] = true
    const scene = buildCell({ carrierOnPort: true, foup: sparse, mapDone: true, slotMap })
    expect(byId(scene.parts, 'wafer-1').material).toBe('waferMapped')
    expect(byId(scene.parts, 'wafer-13').material).toBe('waferMapped')
    expect(byId(scene.parts, 'wafer-7').material).toBe('wafer')
    // Nothing is drawn for the invented slot: a map cannot add wafers to a FOUP.
    expect(wafers(scene.parts).map((part) => part.id)).not.toContain('wafer-8')
  })

  it('keeps every wafer inside its carrier, on the real 10 mm slot pitch', () => {
    const full = { slots: Array.from({ length: 25 }, (_, index) => index + 1), skewed: null } as const
    const parts = wafers(buildCell({ carrierOnPort: true, foup: full }).parts)
    expect(parts).toHaveLength(25)
    const sorted = [...parts].sort((a, b) => a.position[1] - b.position[1])
    const pitch = sorted[1]!.position[1] - sorted[0]!.position[1]
    expect(pitch).toBeCloseTo(FOUP.slotPitch, 6)

    const shell = byId(buildCell({ carrierOnPort: true, foup: full }).parts, 'foup-on-port')
    const bottom = shell.position[1] - FOUP.height / 2
    for (const wafer of parts) {
      expect(wafer.position[1]).toBeGreaterThan(bottom)
      expect(wafer.position[1]).toBeLessThan(bottom + FOUP.height)
    }
    // 25 slots at 10 mm has to fit: if it did not, the pitch or the height is wrong.
    expect(25 * FOUP.slotPitch).toBeLessThan(FOUP.height)
  })

  it('tips the cross-slotted wafer, so the fault is visible and not just a Tag', () => {
    const crossed = { slots: [1, 2, 3], skewed: 2 } as const
    const parts = buildCell({ carrierOnPort: true, foup: crossed }).parts
    expect(byId(parts, 'wafer-2').rotation?.[0]).toBeGreaterThan(0.05)
    expect(byId(parts, 'wafer-1').rotation).toBeUndefined()
  })

  it('draws no wafers when there is no carrier on the port or the vehicle', () => {
    expect(wafers(buildCell({ foup: { slots: [1, 2], skewed: null } }).parts)).toHaveLength(0)
  })

  it('draws the carrier it is carrying, in the air, on the same slots', () => {
    const flying = buildOht({ carrierOnVehicle: true, hoistPosition: 0.5, foup: { slots: [4, 5], skewed: null } })
    expect(wafers(flying.parts).map((part) => part.id)).toEqual(['wafer-4', 'wafer-5'])
    // Fab infrastructure, so it may leave the Cell's envelope — the carrier is cargo.
    for (const part of wafers(flying.parts)) expect(part.ambient).toBe(true)
  })
})
