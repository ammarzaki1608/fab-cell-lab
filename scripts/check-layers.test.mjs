import { describe, expect, it } from 'vitest'
import { mesProblemsIn, problemsIn, stripProse } from './check-layers.mjs'

describe('Layer rule: the Station stays headless', () => {
  it('flags a DOM global used by code', () => {
    expect(problemsIn('const saved = window.localStorage.getItem("x")')).toEqual(["uses 'window'"])
    expect(problemsIn('document.querySelector("#a")')).toEqual(["uses 'document'"])
    expect(problemsIn('requestAnimationFrame(tick)')).toEqual(["uses 'requestAnimationFrame'"])
  })

  it('flags a forbidden import', () => {
    expect(problemsIn("import { useState } from 'react'")).toEqual(["imports 'react'"])
    expect(problemsIn("import * as THREE from 'three'")).toEqual(["imports 'three'"])
  })

  it('ignores the same words in comments and strings', () => {
    expect(problemsIn('// the visible window.  A learner sees it.')).toEqual([])
    expect(problemsIn('/* localStorage is the UI"s problem */ const a = 1')).toEqual([])
    expect(problemsIn('const note = "call window.localStorage"')).toEqual([])
    expect(problemsIn('const url = "https://example.com/window.x"')).toEqual([])
  })

  it('is not fooled by a local variable that merely contains the word', () => {
    expect(problemsIn('const windowSize = 3')).toEqual([])
    expect(problemsIn('const mydocument = {}')).toEqual([])
  })

  it('keeps the MES panel out of the Station', () => {
    // ADR-0006: the host reads Tags, and nothing else.
    expect(mesProblemsIn("import { createStation } from '../station'")).not.toEqual([])
    expect(mesProblemsIn("import { efemCell, type Station } from '../station'")).not.toEqual([])
    expect(mesProblemsIn("export { lab1 } from '../station'")).not.toEqual([])
    expect(mesProblemsIn("import type { TagDecl, TagValue } from '../station'")).toEqual([])
    expect(mesProblemsIn("import { readMes } from './mes'")).toEqual([])
  })

  it('strips prose without moving the code around', () => {
    const source = 'a // b\nc /* d */ e'
    expect(stripProse(source).replace(/ /g, '')).toBe('a\nce')
  })
})
