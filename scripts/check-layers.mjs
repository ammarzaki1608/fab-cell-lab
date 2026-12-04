#!/usr/bin/env node
// ADR-0001: the Station must stay headless, so it may not import React, three.js or the DOM.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const STATION = join(ROOT, 'src/station')
const FORBIDDEN = [
  /^react(-dom)?(\/|$)/,
  /^three(\/|$)/,
  /^@react-three\//,
  /^zustand(\/|$)/,
  /^@codemirror\//,
]
const DOM_GLOBALS = ['document.', 'window.', 'localStorage', 'HTMLElement', 'requestAnimationFrame']

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...walk(path))
    else if (path.endsWith('.ts') || path.endsWith('.tsx')) out.push(path)
  }
  return out
}

const problems = []
for (const file of walk(STATION)) {
  const source = readFileSync(file, 'utf8')
  const shown = relative(ROOT, file)
  for (const match of source.matchAll(/(?:import|from)\s+['"]([^'"]+)['"]/g)) {
    const specifier = match[1]
    if (FORBIDDEN.some((pattern) => pattern.test(specifier))) {
      problems.push(`${shown}: imports '${specifier}'`)
    }
  }
  for (const global of DOM_GLOBALS) {
    if (new RegExp(`\\b${global.replace('.', '\\.')}`).test(source)) {
      problems.push(`${shown}: uses '${global}'`)
    }
  }
}

if (problems.length > 0) {
  console.error('Layer rule violated (ADR-0001: the Station must be headless):')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log('Layer rule OK: src/station is headless.')
