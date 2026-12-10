import { describe, expect, it } from 'vitest'
import { efemCell } from './cells/efem'
import { HOME_POSE, TRANSFER_PIVOT, TRANSFER_STATIONS, transferOf } from './cells/transfer'
import { createStation, type Station } from './station'
import { poseOf, stationIndex } from './mechanisms/waferTransfer'

const stationOf = (): Station => {
  const station = createStation(efemCell)
  // The carrier is open on a docked port: what Lab 3 leaves behind. Forced, not
  // written, because the port door Mechanism would overwrite a written value
  // within a millisecond.
  station.force('DoorOpenSensor', true)
  station.force('DockInSensor', true)
  station.force('CarrierPresent', true)
  return station
}

const index = (name: string): number => stationIndex(transferOf(0), name)

/** Drive the robot to a station and let it settle. */
const goTo = (station: Station, name: string, ms = 1600): void => {
  station.setInput('RobotStationCmd', index(name))
  station.advanceByMs(ms)
}

describe('the transfer robot', () => {
  it('comes up at home, in position, with an empty blade', () => {
    const station = stationOf()
    station.advanceByMs(50)
    expect(station.read('RobotAtStation')).toBe(0)
    expect(station.read('RobotInPosition')).toBe(true)
    expect(station.read('VacuumOk')).toBe(false)
    expect(station.read('ChamberWaferPresent')).toBe(false)
    // The two axis Tags start where the renderer expects the arm to be drawn.
    expect(station.read('RobotTheta')).toBeCloseTo(HOME_POSE.theta, 2)
    expect(station.read('RobotRadius')).toBeCloseTo(HOME_POSE.radius, 2)
  })

  it('says where it is, not where it was told to go', () => {
    const station = stationOf()
    station.setInput('RobotStationCmd', index('LoadPort'))
    station.advanceByMs(100)
    // A command is an intention: mid-move it is still at home.
    expect(station.read('RobotInPosition')).toBe(false)
    expect(station.read('RobotAtStation')).toBe(0)
    station.advanceByMs(1500)
    expect(station.read('RobotAtStation')).toBe(index('LoadPort'))
    expect(station.read('RobotInPosition')).toBe(true)
    const pose = poseOf(transferOf(0), index('LoadPort'))
    expect(station.read('RobotTheta')).toBeCloseTo(pose.theta, 2)
    expect(station.read('RobotRadius')).toBeCloseTo(pose.radius, 2)
  })

  it('grips a wafer a quarter of a second after the command, not when asked', () => {
    const station = stationOf()
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(100)
    expect(station.read('VacuumOk')).toBe(false)
    station.advanceByMs(400)
    expect(station.read('VacuumOk')).toBe(true)
  })

  it('cannot reach into a carrier whose door is shut', () => {
    const station = createStation(efemCell)
    station.force('DockInSensor', true)
    station.force('CarrierPresent', true)
    // DoorOpenSensor is left to the port door, which is shut.
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(800)
    expect(station.read('VacuumOk')).toBe(false)
  })

  it('takes the wafer to the aligner, leaves it there, and aligns it', () => {
    const station = stationOf()
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(400)
    expect(station.read('VacuumOk')).toBe(true)

    goTo(station, 'Aligner')
    expect(station.read('AlignerWaferPresent')).toBe(false)
    station.setInput('VacuumCmd', false)
    station.advanceByMs(50)
    expect(station.read('AlignerWaferPresent')).toBe(true)

    // The aligner only turns with a start signal, and only finishes when it has.
    station.setInput('AlignerStart', true)
    const angleAtStart = Number(station.read('AlignerAngle'))
    expect(angleAtStart).toBe(0)
    station.advanceByMs(300)
    expect(station.read('AlignerDone')).toBe(false)
    // The chuck's angle is published so the scene can turn it: a spinning disc
    // with nothing to see on it looks like a disc standing still.
    const angleHalfway = Number(station.read('AlignerAngle'))
    expect(angleHalfway).toBeGreaterThan(0)
    station.advanceByMs(600)
    expect(station.read('AlignerDone')).toBe(true)
    expect(Number(station.read('AlignerAngle'))).toBeGreaterThan(angleHalfway)

    // Picking it up clears the chuck. The alignment belonged to that wafer, so
    // it stays reported until a different wafer arrives and has to be aligned.
    station.setInput('VacuumCmd', true)
    station.advanceByMs(400)
    expect(station.read('AlignerWaferPresent')).toBe(false)
    expect(station.read('AlignerDone')).toBe(true)

    // Put it back: a wafer on the chuck that has not been aligned is not aligned.
    station.setInput('VacuumCmd', false)
    station.advanceByMs(100)
    expect(station.read('AlignerDone')).toBe(false)
  })

  it('will not move into the chamber through a shut slit valve', () => {
    const station = stationOf()
    goTo(station, 'Aligner')
    station.setInput('RobotStationCmd', index('Chamber'))
    station.advanceByMs(800)
    expect(station.read('RobotBlocked')).toBe(true)
    expect(station.read('RobotAtStation')).toBe(index('Aligner'))
    expect(station.read('RobotInPosition')).toBe(false)

    station.setInput('SlitValveCmd', true)
    station.advanceByMs(700)
    expect(station.read('SlitValveOpenSensor')).toBe(true)
    expect(station.read('RobotBlocked')).toBe(false)
    // The stall cost no motion, so the move starts from where it was stopped.
    station.advanceByMs(1500)
    expect(station.read('RobotAtStation')).toBe(index('Chamber'))
  })

  it('will not move out of the chamber through a shut slit valve either', () => {
    const station = stationOf()
    station.setInput('SlitValveCmd', true)
    station.advanceByMs(700)
    goTo(station, 'Chamber')
    expect(station.read('RobotAtStation')).toBe(index('Chamber'))

    // Shut the gate on the arm: the way in is the way out, so the retreat
    // stalls instead of dragging whatever it holds through the chamber wall.
    station.setInput('SlitValveCmd', false)
    station.setInput('RobotStationCmd', index('Home'))
    station.advanceByMs(800)
    expect(station.read('SlitValveOpenSensor')).toBe(false)
    expect(station.read('RobotBlocked')).toBe(true)
    expect(station.read('RobotAtStation')).toBe(index('Chamber'))

    station.setInput('SlitValveCmd', true)
    station.advanceByMs(700)
    expect(station.read('RobotBlocked')).toBe(false)
    station.advanceByMs(1500)
    expect(station.read('RobotAtStation')).toBe(index('Home'))
  })

  it('drops a wafer whose vacuum switch stops reading vacuum', () => {
    const station = stationOf()
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(400)
    expect(station.read('VacuumOk')).toBe(true)

    // A vacuum failure: the switch sees nothing while a wafer is on the blade.
    station.force('VacuumOk', false)
    station.advanceByMs(30)
    expect(station.read('WaferLost')).toBe(true)
    station.release('VacuumOk')
    // The blade is empty, and releasing it at the chamber puts nothing there.
    goTo(station, 'Aligner')
    station.setInput('VacuumCmd', false)
    station.advanceByMs(100)
    expect(station.read('AlignerWaferPresent')).toBe(false)
  })

  it('carries nothing out of an empty carrier', () => {
    const station = createStation(efemCell)
    station.useFoup({ slots: [], skewed: null })
    station.force('DoorOpenSensor', true)
    station.force('DockInSensor', true)
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(800)
    expect(station.read('VacuumOk')).toBe(false)
  })

  it('goes back to home, and to a full carrier, on reset', () => {
    const station = stationOf()
    goTo(station, 'LoadPort')
    station.setInput('VacuumCmd', true)
    station.advanceByMs(400)
    station.setInput('VacuumCmd', false)
    station.advanceByMs(100)
    station.reset()
    station.advanceByMs(20)
    expect(station.read('RobotAtStation')).toBe(0)
    expect(station.read('VacuumOk')).toBe(false)
    // The carrier is full again: the pick the reset undid never happened.
    expect(station.read('AlignerWaferPresent')).toBe(false)
  })
})

describe('the transfer stations', () => {
  it('places every station within the arm’s reach of the pivot', () => {
    const config = transferOf(0)
    for (const station of TRANSFER_STATIONS) {
      const pose = poseOf(config, stationIndex(config, station.name))
      expect(pose.radius).toBeGreaterThan(0.1)
      // Two links the same length reach at most twice one of them.
      expect(pose.radius).toBeLessThan(2 * 0.17)
    }
  })

  it('keeps the pivot inside the Cell and every station in front of the frame', () => {
    expect(Math.abs(TRANSFER_PIVOT.x)).toBeLessThan(0.6)
    for (const station of TRANSFER_STATIONS) {
      expect(Math.abs(station.x)).toBeLessThan(0.6)
      expect(Math.abs(station.z)).toBeLessThan(0.46)
    }
  })
})
