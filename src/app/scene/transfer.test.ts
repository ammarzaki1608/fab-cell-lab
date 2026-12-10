import { describe, expect, it } from 'vitest'
import { TRANSFER_STATIONS } from '../../station'
import { FOUP } from './dimensions'
import { buildCell, outsideEnvelope, type Part } from './parts'
import { armPose, buildTransfer, CHAMBER_MOUTH } from './transfer'
import {
  ALIGNER,
  ALIGNER_AT,
  BLADE,
  CHAMBER,
  CHAMBER_AT,
  LINK,
  PIVOT,
  WAFER_PLANE_Y,
} from './transferGeometry'

const byId = (parts: readonly Part[], id: string): Part => {
  const found = parts.find((part) => part.id === id)
  if (!found) throw new Error(`no part '${id}'`)
  return found
}

const reachOf = (station: { readonly x: number; readonly z: number }) =>
  Math.hypot(station.x - PIVOT.x, station.z - PIVOT.z)

describe('The transfer robot', () => {
  it('can physically reach every station it is told about', () => {
    for (const station of TRANSFER_STATIONS) {
      const reach = reachOf(station)
      // A two-link arm cannot reach further than its links laid end to end.
      expect(reach, station.name).toBeLessThanOrEqual(LINK * 2)
      // Nor fold closer than the difference between them — equal links, so zero.
      expect(reach, station.name).toBeGreaterThan(0.05)
    }
  })

  it('puts the wrist on the station the Mechanism named', () => {
    for (const station of TRANSFER_STATIONS) {
      const theta = Math.atan2(station.x - PIVOT.x, station.z - PIVOT.z)
      const pose = armPose(theta, reachOf(station))
      expect(pose.wrist.x).toBeCloseTo(station.x, 6)
      expect(pose.wrist.z).toBeCloseTo(station.z, 6)
    }
  })

  it('keeps its elbow on one side, so a sweep does not flip the arm', () => {
    const side = (station: { readonly x: number; readonly z: number }) => {
      const theta = Math.atan2(station.x - PIVOT.x, station.z - PIVOT.z)
      const pose = armPose(theta, reachOf(station))
      // Cross product of the chord with the elbow offset: sign is the side.
      const chordX = pose.wrist.x - PIVOT.x
      const chordZ = pose.wrist.z - PIVOT.z
      const elbowX = pose.elbow.x - PIVOT.x
      const elbowZ = pose.elbow.z - PIVOT.z
      return Math.sign(chordX * elbowZ - chordZ * elbowX)
    }
    const sides = TRANSFER_STATIONS.map(side)
    expect(new Set(sides).size).toBe(1)
  })

  it('draws the arm at the home pose when nothing has moved', () => {
    const parts = buildTransfer().parts
    const upper = byId(parts, 'robot-link-upper')
    const blade = byId(parts, 'robot-blade')
    expect(upper.position[1]).toBeCloseTo(WAFER_PLANE_Y, 6)
    // The blade sits under the wafer, not through it.
    expect(blade.position[1]).toBeLessThan(WAFER_PLANE_Y)
    expect(parts.some((part) => part.id === 'robot-wafer')).toBe(false)
  })

  it('draws a wafer on the blade only when the vacuum switch says so', () => {
    const empty = buildTransfer({ holding: false }).parts
    const held = buildTransfer({ holding: true }).parts
    expect(empty.some((part) => part.id === 'robot-wafer')).toBe(false)
    const wafer = byId(held, 'robot-wafer')
    expect(wafer.shape.kind).toBe('cylinder')
    expect(wafer.shape.kind === 'cylinder' && wafer.shape.radius * 2).toBeCloseTo(FOUP.waferDiameter, 6)
  })

  it('moves the arm with its Servo axes, not with a time', () => {
    const chamber = TRANSFER_STATIONS.find((station) => station.name === 'Chamber')!
    const atHome = byId(buildTransfer({ robotTheta: 0.4, robotRadius: 0.2 }).parts, 'robot-link-fore')
    const atChamber = byId(
      buildTransfer({
        robotTheta: Math.atan2(chamber.x - PIVOT.x, chamber.z - PIVOT.z),
        robotRadius: reachOf(chamber),
      }).parts,
      'robot-link-fore',
    )
    expect(Math.abs(atHome.position[2] - atChamber.position[2])).toBeGreaterThan(0.05)
  })
})

describe('The slit valve', () => {
  it('is a slit: wide enough for a wafer, too thin for anything else', () => {
    expect(CHAMBER.slitWidth).toBeGreaterThan(FOUP.waferDiameter)
    expect(CHAMBER.slitHeight).toBeGreaterThan(FOUP.waferThickness * 4)
    expect(CHAMBER.slitHeight).toBeLessThan(FOUP.waferDiameter / 3)
  })

  it('covers the slit when shut and clears it when open', () => {
    const shut = byId(buildTransfer({ slitOpen: 0 }).parts, 'slit-gate')
    const open = byId(buildTransfer({ slitOpen: 1 }).parts, 'slit-gate')
    const gate = shut.shape.kind === 'box' ? shut.shape.size[1] : 0
    expect(gate).toBeGreaterThan(CHAMBER.slitHeight)
    const drop = shut.position[1] - open.position[1]
    expect(drop).toBeCloseTo(CHAMBER.gateTravel, 6)
    // The top of the gate ends up below the bottom of the slit.
    const slitBottom = WAFER_PLANE_Y - CHAMBER.slitHeight / 2
    expect(open.position[1] + gate / 2).toBeLessThanOrEqual(slitBottom)
    // And the plate stays in front of the chamber face, not inside it.
    expect(open.position[2]).toBeGreaterThan(CHAMBER.frontZ)
  })
})

describe('The aligner', () => {
  it('spins its marks with AlignerAngle and keeps them on the chuck', () => {
    const at = (angle: number) => byId(buildTransfer({ alignerAngle: angle }).parts, 'aligner-mark-a')
    const start = at(0)
    const quarter = at(Math.PI / 2)
    expect(start.position[0] - quarter.position[0]).not.toBeCloseTo(0, 3)
    for (const part of [start, quarter]) {
      const offset = Math.hypot(part.position[0] - ALIGNER_AT.x, part.position[2] - ALIGNER_AT.z)
      expect(offset).toBeLessThan(ALIGNER.radius)
      expect(offset).toBeGreaterThan(0)
    }
  })

  it('draws the wafer on the chuck only while it is there', () => {
    expect(buildTransfer({ alignerWafer: false }).parts.some((part) => part.id === 'aligner-wafer')).toBe(false)
    expect(buildTransfer({ alignerWafer: true }).parts.some((part) => part.id === 'aligner-wafer')).toBe(true)
  })
})

describe('The chamber', () => {
  it('holds the wafer behind the slit, not in front of it', () => {
    const wafer = byId(buildTransfer({ chamberWafer: true }).parts, 'chamber-wafer')
    expect(CHAMBER_AT.z).toBeLessThan(CHAMBER.frontZ)
    expect(wafer.position[2]).toBeLessThan(CHAMBER.frontZ - CHAMBER.wall)
    expect(wafer.position[1]).toBeCloseTo(WAFER_PLANE_Y, 6)
    expect(CHAMBER_MOUTH[2]).toBeLessThan(CHAMBER.frontZ)
  })

  it('builds the chamber inside the Cell it stands in', () => {
    const chamberParts = buildCell().parts.filter((part) => part.id.startsWith('chamber-'))
    expect(chamberParts.length).toBeGreaterThan(6)
    for (const part of chamberParts) {
      expect(outsideEnvelope(part), `${part.id} is outside the Cell envelope`).toBe(false)
    }
  })
})

describe('The carrier and the wafers that left it', () => {
  it('shows one fewer wafer for each one that is out of the carrier', () => {
    const count = (wafersAway: number): number =>
      buildCell({ carrierOnPort: true, foup: { slots: [1, 2, 3, 4, 5], skewed: null }, wafersAway }).parts.filter(
        (part) => part.id.startsWith('wafer-'),
      ).length
    expect(count(0)).toBe(5)
    expect(count(1)).toBe(4)
    expect(count(3)).toBe(2)
    // A count that outgrows the carrier empties it rather than drawing negative.
    expect(count(9)).toBe(0)
  })

  it('never draws the same wafer in two places', () => {
    const scene = buildCell({
      carrierOnPort: true,
      foup: { slots: [1, 2, 3], skewed: null },
      wafersAway: 1,
      holding: true,
      alignerWafer: true,
      chamberWafer: true,
    })
    const ids = scene.parts.map((part) => part.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('Moving parts and the renderer', () => {
  it('moves the transfer kit with Tags only, so a paused Scan draws what it left', () => {
    const a = buildTransfer({ robotTheta: -1, robotRadius: 0.3, slitOpen: 0 })
    const b = buildTransfer({ robotTheta: -1, robotRadius: 0.3, slitOpen: 0 })
    expect(JSON.stringify(a.parts)).toBe(JSON.stringify(b.parts))
    expect(a.parts.map((part) => part.id)).not.toContain('door')
  })

  it('keeps the whole moving kit inside the Cell envelope', () => {
    const chamber = TRANSFER_STATIONS.find((station) => station.name === 'Chamber')!
    const poses = TRANSFER_STATIONS.map((station) => ({
      robotTheta: Math.atan2(station.x - PIVOT.x, station.z - PIVOT.z),
      robotRadius: reachOf(station),
    }))
    expect(poses.length).toBe(4)
    for (const pose of poses) {
      const parts = buildTransfer({ ...pose, holding: true, alignerWafer: true, chamberWafer: true, slitOpen: 1 }).parts
      for (const part of parts) {
        expect(outsideEnvelope(part), `${part.id} is outside the Cell envelope`).toBe(false)
      }
    }
    // Twice the blade is twice the reach: the blade must not out-length the arm.
    expect(BLADE).toBeLessThan(LINK * 2)
    expect(reachOf(chamber)).toBeLessThan(LINK * 2)
  })
})
