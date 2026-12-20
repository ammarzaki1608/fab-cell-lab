import { describe, expect, it } from 'vitest'
import { efemCell } from '../cells/efem'
import { gradeLab, LABS, lab1 } from '../lab'
import { compileProgram, createStation } from '../station'
import {
  addElement,
  addRung,
  energise,
  newBox,
  newBranch,
  newCoil,
  newContact,
  reader,
  removeElement,
  removeRung,
  replaceElement,
  rungOfLine,
  uniqueInstance,
} from './index'
import { lowerLadder } from './lower'
import type { BoxParam, LadderDocument, LadderElement, Rung } from './types'

const rung = (comment: string, elements: readonly LadderElement[]): Rung => ({ id: 'rung-1', comment, elements })
const doc = (...rungs: readonly Rung[]): LadderDocument => ({ rungs })
const box = (instance: string, fb: 'TON' | 'TOF' | 'TP' | 'R_TRIG' | 'F_TRIG' | 'CTU' | 'CTD' | 'RS' | 'SR' | 'PID', params: readonly BoxParam[] = []): LadderElement => ({
  kind: 'box',
  instance,
  fb,
  params,
})

const lowered = (document: LadderDocument): string => {
  const result = lowerLadder(document)
  if (!result.ok) throw new Error(result.diagnostics.map((item) => item.message).join('; '))
  return result.source
}

const run = (document: LadderDocument) => {
  const station = createStation(efemCell)
  const loaded = station.load(lowered(document))
  if (!loaded.ok) throw new Error(loaded.diagnostics.map((item) => item.message).join('; '))
  return station
}

describe('Ladder lowers to Structured Text', () => {
  it('writes contacts in series as AND, and a negated contact as NOT', () => {
    const source = lowered(
      doc(
        rung('', [
          newContact('OpenBtn'),
          newContact('RobotHome'),
          newContact('TransferActive', true),
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    expect(source).toContain('DoorOpenCmd := OpenBtn AND RobotHome AND NOT TransferActive;')
  })

  it('writes parallel paths as an OR, inside the series chain', () => {
    const branch = newBranch()
    const source = lowered(
      doc(
        rung('', [
          { ...branch, paths: [[newContact('OpenBtn')], [newContact('RobotHome')]] },
          newContact('TransferActive', true),
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    expect(source).toContain('DoorOpenCmd := (OpenBtn OR RobotHome) AND NOT TransferActive;')
  })

  it('writes a set and a reset coil as an IF, so they remember', () => {
    const set = lowered(doc(rung('', [newContact('OpenBtn'), newCoil('MapDone', 'set')])))
    const reset = lowered(doc(rung('', [newContact('OpenBtn'), newCoil('MapDone', 'reset')])))
    expect(set).toContain('IF OpenBtn THEN MapDone := TRUE; END_IF;')
    expect(reset).toContain('IF OpenBtn THEN MapDone := FALSE; END_IF;')
  })

  it('writes a rung with no contact as a coil on TRUE — the rail is always power', () => {
    expect(lowered(doc(rung('', [newCoil('DoorOpenCmd')])))).toContain('DoorOpenCmd := TRUE;')
  })

  it('declares a block once in a VAR block and calls it with its input wired to the rung', () => {
    const source = lowered(
      doc(
        rung('', [
          newContact('OpenBtn'),
          newContact('RobotHome'),
          box('DoorTimer', 'TON', [{ name: 'PT', value: 'T#2s' }]),
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    expect(source).toContain('VAR\n  DoorTimer : TON;\nEND_VAR')
    expect(source).toContain('DoorTimer(IN := OpenBtn AND RobotHome, PT := T#2s);')
    expect(source).toContain('DoorOpenCmd := DoorTimer.Q;')
    // The call has to come before the coil that reads it, or the coil reads last Scan's Q.
    expect(source.indexOf('DoorTimer(IN := ')).toBeLessThan(source.indexOf('DoorOpenCmd := DoorTimer.Q;'))
  })

  it('gives a block a VAR entry even when no coil follows it', () => {
    const source = lowered(doc(rung('', [newContact('OpenBtn'), box('Edge', 'R_TRIG')])))
    expect(source).toContain('Edge : R_TRIG;')
    expect(source).toContain('Edge(CLK := OpenBtn);')
  })

  it('declares one instance called twice only once', () => {
    const source = lowered(
      doc(
        { id: 'rung-1', comment: '', elements: [newContact('OpenBtn'), box('T1', 'TON', [{ name: 'PT', value: 'T#1s' }]), newCoil('MapDone', 'set')] },
        { id: 'rung-2', comment: '', elements: [newContact('RobotHome'), box('T1', 'TON', [{ name: 'PT', value: 'T#1s' }]), newCoil('CarrierReady', 'set')] },
      ),
    )
    expect(source.match(/T1 : TON;/g)).toHaveLength(1)
    expect(source.match(/T1\(IN := /g)).toHaveLength(2)
  })

  it('keeps a comment from closing the ST comment it is written into', () => {
    const source = lowered(doc(rung('a comment that tries to end early *) and carries on', [newCoil('DoorOpenCmd')])))
    expect(compileProgram(source, efemCell.tags).ok).toBe(true)
  })

  it('compiles whatever it lowers, through the one checker', () => {
    const result = lowerLadder(lab1.ladder!.reference)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(compileProgram(result.source, efemCell.tags)).toEqual({ ok: true, program: expect.anything() })
  })
})

describe('A ladder that cannot run is refused with a reason, not lowered hopefully', () => {
  const refused = (document: LadderDocument): readonly string[] => {
    const result = lowerLadder(document)
    expect(result.ok).toBe(false)
    return result.ok ? [] : result.diagnostics.map((item) => item.message)
  }

  it('says which rung is empty', () => {
    const messages = refused(doc(rung('', []), rung('', [newCoil('DoorOpenCmd')])))
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('is empty')
  })

  it('says a coil ends the rung', () => {
    const messages = refused(
      doc(rung('', [newContact('OpenBtn'), newCoil('DoorOpenCmd'), newContact('RobotHome'), newCoil('MapDone')])),
    )
    expect(messages[0]).toContain('ends a rung')
  })

  it('says a rung with no coil or block does nothing', () => {
    expect(refused(doc(rung('', [newContact('OpenBtn'), newContact('RobotHome')])))[0]).toContain('no coil or block')
  })

  it('says a contact or a coil with no Tag reads nothing', () => {
    expect(refused(doc(rung('', [newContact(''), newCoil('DoorOpenCmd')])))[0]).toContain('contact with no Tag')
    expect(refused(doc(rung('', [newContact('OpenBtn'), newCoil('')])))[0]).toContain('coil with no Tag')
  })

  it('says an empty parallel path short-circuits the rung', () => {
    const messages = refused(
      doc(rung('', [{ kind: 'branch', paths: [[newContact('OpenBtn')], []] }, newCoil('DoorOpenCmd')])),
    )
    expect(messages[0]).toContain('empty parallel path')
    expect(refused(doc(rung('', [{ kind: 'branch', paths: [] }, newCoil('DoorOpenCmd')])))[0]).toContain('no paths')
  })

  it('says a block needs a name, and a name that is one word', () => {
    expect(refused(doc(rung('', [box('', 'TON'), newCoil('DoorOpenCmd')])))[0]).toContain('no instance name')
    expect(refused(doc(rung('', [box('2 fast', 'TON'), newCoil('DoorOpenCmd')])))[0]).toContain('not one word')
  })

  it('says an analog loop has no power flow to be part of', () => {
    const messages = refused(doc(rung('', [newContact('OpenBtn'), box('Loop', 'PID'), newCoil('DoorOpenCmd')])))
    expect(messages[0]).toContain('no Q output')
  })

  it('says one name is one block', () => {
    const messages = refused(
      doc(
        { id: 'a', comment: '', elements: [box('Share', 'TON', [{ name: 'PT', value: 'T#1s' }]), newCoil('MapDone')] },
        { id: 'b', comment: '', elements: [box('Share', 'TOF', [{ name: 'PT', value: 'T#1s' }]), newCoil('CarrierReady')] },
      ),
    )
    expect(messages[0]).toContain('One name, one block')
  })

  it('points a checker diagnostic at the rung it came from', () => {
    const document = doc(
      rung('', [newContact('OpenBtn'), newCoil('DoorOpenCmd')]),
      rung('', [newContact('NotATag'), newCoil('MapDone')]),
    )
    const result = lowerLadder(document)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const checked = compileProgram(result.source, efemCell.tags)
    expect(checked.ok).toBe(false)
    if (checked.ok) return
    const mapped = checked.diagnostics.map((item) => rungOfLine(result.spans, item.line)?.rungIndex)
    expect(mapped).toContain(1)
    expect(mapped).not.toContain(0)
  })
})

describe('A lowered rung runs on the same Station as a typed Program', () => {
  it('runs a parallel branch on the OR of its paths', () => {
    const station = run(
      doc(
        rung('', [
          { kind: 'branch', paths: [[newContact('OpenBtn')], [newContact('RobotHome')]] },
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    // RobotHome starts TRUE: the second path conducts.
    station.step(1)
    expect(station.read('DoorOpenCmd')).toBe(true)
    station.setInput('RobotHome', false)
    station.step(1)
    expect(station.read('DoorOpenCmd')).toBe(false)
    station.setInput('OpenBtn', true)
    station.step(1)
    expect(station.read('DoorOpenCmd')).toBe(true)
  })

  it('sets, holds and resets through a set coil and a reset coil', () => {
    const station = run(
      doc(
        rung('', [newContact('OpenBtn'), newCoil('SequenceFault', 'set')]),
        rung('', [newContact('TransferActive'), newCoil('SequenceFault', 'reset')]),
        rung('', [newContact('SequenceFault'), newCoil('MapDone')]),
      ),
    )
    station.step(1)
    expect(station.read('MapDone')).toBe(false)
    station.setInput('OpenBtn', true)
    station.step(1)
    expect(station.read('SequenceFault')).toBe(true)
    expect(station.read('MapDone')).toBe(true)
    // The button is released: a set coil remembers, where a plain coil would not.
    station.setInput('OpenBtn', false)
    station.step(5)
    expect(station.read('SequenceFault')).toBe(true)
    station.setInput('TransferActive', true)
    station.step(1)
    expect(station.read('SequenceFault')).toBe(false)
    expect(station.read('MapDone')).toBe(false)
  })

  it('waits on a timer box before the coil it feeds, in Sim Time', () => {
    const station = run(
      doc(
        rung('', [
          newContact('OpenBtn'),
          box('DoorTimer', 'TON', [{ name: 'PT', value: 'T#300ms' }]),
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    station.setInput('OpenBtn', true)
    station.step(29)
    expect(station.read('DoorOpenCmd')).toBe(false)
    station.step(2)
    expect(station.read('DoorOpenCmd')).toBe(true)
    expect(station.snapshot().instances.DoorTimer?.Q).toBe(true)
    // Let the button go and the timer drops out of time, which drops the coil.
    station.setInput('OpenBtn', false)
    station.step(2)
    expect(station.read('DoorOpenCmd')).toBe(false)
  })

  it('carries a counter box into the rung that reads its Q', () => {
    const station = run(
      doc(
        rung('', [
          { kind: 'branch', paths: [[newContact('OpenBtn')]] },
          box('Count', 'CTU', [{ name: 'PV', value: '3' }]),
          newCoil('DoorOpenCmd'),
        ]),
      ),
    )
    for (let press = 0; press < 3; press += 1) {
      station.setInput('OpenBtn', true)
      station.step(2)
      station.setInput('OpenBtn', false)
      station.step(2)
    }
    expect(station.read('DoorOpenCmd')).toBe(true)
    expect(station.snapshot().instances.Count?.CV).toBe(3)
  })

  // The rule for every Lab that carries a ladder: its reference rungs must pass
  // every Case and its starting rungs must fail some — the same rule as a Lab's
  // Structured Text, because it is graded as the same Program.
  for (const lab of LABS.filter((item) => item.ladder !== undefined)) {
    it(`passes Lab ${lab.number} in ladder, and its ladder starting rungs fail it`, () => {
      const reference = lowerLadder(lab.ladder!.reference)
      const starting = lowerLadder(lab.ladder!.starting)
      expect(reference.ok && starting.ok).toBe(true)
      if (!reference.ok || !starting.ok) return

      const pass = gradeLab(lab, reference.source)
      expect(pass.diagnostics).toBeNull()
      expect(pass.passed).toBe(true)
      expect(pass.cases).toHaveLength(lab.cases.length)
      expect(pass.cases.every((item) => item.passed)).toBe(true)

      const fail = gradeLab(lab, starting.source)
      expect(fail.passed).toBe(false)
      expect(fail.cases.filter((item) => !item.passed).length).toBeGreaterThan(0)
    })
  }
})

describe('Power flow, read from one Scan', () => {
  const values = (overrides: Record<string, boolean>) => ({
    values: {
      OpenBtn: false,
      RobotHome: true,
      TransferActive: false,
      DoorOpenCmd: false,
      ...overrides,
    },
    instances: {},
  })

  it('lights a contact only when power reaches it and it conducts', () => {
    const document = lab1.ladder!.reference
    const flowing = energise(document, values({ OpenBtn: true }))
    expect(flowing[0]?.elements.map((item) => item.powered)).toEqual([true, true, true, true])
    // An open contact stops the chain: the contacts after it stay dark.
    const blocked = energise(document, values({ OpenBtn: false }))
    expect(blocked[0]?.elements.map((item) => item.powered)).toEqual([false, false, false, false])
    // A permissive drops: the NC contact still conducts, but nothing reaches it.
    const away = energise(document, values({ OpenBtn: true, RobotHome: false }))
    expect(away[0]?.elements.map((item) => item.powered)).toEqual([true, false, false, false])
  })

  it('gives every parallel path its own reading, and the branch the OR of them', () => {
    const document = doc(
      rung('', [{ kind: 'branch', paths: [[newContact('OpenBtn')], [newContact('RobotHome')]] }, newCoil('DoorOpenCmd')]),
    )
    const power = energise(document, values({ OpenBtn: false }))[0]!
    expect(power.elements[0]?.powered).toBe(true)
    expect(power.elements[0]?.paths?.map((path) => path.map((item) => item.powered))).toEqual([[false], [true]])
    expect(power.elements[1]?.powered).toBe(true)
  })

  it('lights a coil with the power that reaches it, and reads a box from its own member', () => {
    const document = doc(
      rung('', [newContact('OpenBtn'), box('DoorTimer', 'TON', [{ name: 'PT', value: 'T#1s' }]), newCoil('DoorOpenCmd')]),
    )
    const snapshot = {
      values: { OpenBtn: true, DoorOpenCmd: false },
      instances: { DoorTimer: { Q: false, PT: 1000 } },
    }
    const dark = energise(document, snapshot)[0]!
    expect(dark.elements.map((item) => item.powered)).toEqual([true, true, false])
    const lit = energise(document, { ...snapshot, instances: { DoorTimer: { Q: true, PT: 1000 } } })[0]!
    expect(lit.elements.map((item) => item.powered)).toEqual([true, true, true])
  })

  it('reads Tag and member names however they were typed', () => {
    const read = reader({
      values: { OpenBtn: true },
      instances: { DoorTimer: { Q: true } },
    })
    expect(read('openbtn')).toBe(true)
    expect(read('DOORTIMER.q')).toBe(true)
    expect(read('DoorTimer.ET')).toBe(false)
    expect(read('Missing')).toBe(false)
  })
})

describe('Editing a ladder document', () => {
  it('adds a contact in front of the coil, never after it', () => {
    const start = doc(rung('', [newContact('OpenBtn'), newCoil('DoorOpenCmd')]))
    const next = addElement(start, 0, newContact('RobotHome'))
    expect(next.rungs[0]?.elements.map((element) => element.kind)).toEqual(['contact', 'contact', 'coil'])
    expect(next.rungs[0]?.elements[2]).toMatchObject({ tag: 'DoorOpenCmd' })
  })

  it('puts a new coil at the end, replacing the one already there', () => {
    const start = doc(rung('', [newContact('OpenBtn'), newCoil('DoorOpenCmd')]))
    const next = addElement(start, 0, newCoil('MapDone', 'set'))
    expect(next.rungs[0]?.elements).toHaveLength(2)
    expect(next.rungs[0]?.elements[1]).toMatchObject({ tag: 'MapDone', mode: 'set' })
  })

  it('names a new block so it cannot collide with one already in the document', () => {
    const start = addElement(doc(rung('', [newCoil('DoorOpenCmd')])), 0, newBox('TON', uniqueInstance({ rungs: [] }, 'TON')))
    expect(uniqueInstance({ rungs: [] }, 'TON')).toBe('TON_1')
    expect(uniqueInstance(start, 'TON')).toBe('TON_2')
    expect(uniqueInstance(start, 'CTU')).toBe('CTU_1')
  })

  it('adds and removes rungs with ids that stay unique', () => {
    const one = addRung({ rungs: [] })
    const two = addRung(one)
    expect(two.rungs.map((item) => item.id)).toEqual(['rung-1', 'rung-2'])
    expect(removeRung(two, 0).rungs.map((item) => item.id)).toEqual(['rung-2'])
    expect(addRung(removeRung(two, 0)).rungs.map((item) => item.id)).toEqual(['rung-2', 'rung-1'])
  })

  it('edits a branch path without touching the rest of the rung', () => {
    const start = doc(
      rung('', [
        { kind: 'branch', paths: [[newContact('OpenBtn')], [newContact('RobotHome')]] },
        newCoil('DoorOpenCmd'),
      ]),
    )
    const branch = start.rungs[0]!.elements[0]!
    if (branch.kind !== 'branch') throw new Error('expected a branch')
    const flipped = replaceElement(start, 0, 0, {
      ...branch,
      paths: branch.paths.map((path, index) => (index === 1 ? [newContact('RobotHome', true)] : path)),
    })
    const edited = flipped.rungs[0]!.elements[0]!
    expect(edited.kind === 'branch' && edited.paths[1]?.[0]).toMatchObject({ tag: 'RobotHome', negated: true })
    expect(start.rungs[0]!.elements[0]).toMatchObject({ paths: [[{ negated: false }], [{ negated: false }]] })
    expect(removeElement(start, 0, 0).rungs[0]?.elements.map((item) => item.kind)).toEqual(['coil'])
  })
})
