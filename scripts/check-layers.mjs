#!/usr/bin/env node
// ADR-0001: the Station must stay headless, so it may not import React, three.js
// or the DOM. The scan reads code, not prose: comments and string literals are
// stripped first, so a comment mentioning `window` cannot fail the build.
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
const DOM_GLOBALS = ['document', 'window', 'localStorage', 'HTMLElement', 'requestAnimationFrame', 'navigator']

/**
 * Remove comments and string literals, keeping newlines so line numbers survive.
 * Crude on purpose: it must not need a TypeScript parser to guard one rule.
 */
export function stripProse(source, { keepStrings = false } = {}) {
  let out = ''
  let index = 0
  while (index < source.length) {
    const rest = source.slice(index)

    if (keepStrings && (rest[0] === '"' || rest[0] === "'" || rest[0] === '`')) {
      out += rest[0]
      index += 1
      continue
    }

    if (rest.startsWith('//')) {
      const end = source.indexOf('\n', index)
      out += ' '.repeat((end === -1 ? source.length : end) - index)
      index = end === -1 ? source.length : end
      continue
    }
    if (rest.startsWith('/*')) {
      const end = source.indexOf('*/', index + 2)
      const stop = end === -1 ? source.length : end + 2
      out += source.slice(index, stop).replace(/[^\n]/g, ' ')
      index = stop
      continue
    }
    const quote = rest[0]
    if (quote === '"' || quote === "'" || quote === '`') {
      let cursor = index + 1
      while (cursor < source.length) {
        if (source[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (source[cursor] === quote) break
        cursor += 1
      }
      const stop = Math.min(cursor + 1, source.length)
      out += source.slice(index, stop).replace(/[^\n]/g, ' ')
      index = stop
      continue
    }
    out += rest[0]
    index += 1
  }
  return out
}

/** Problems found in one file's source. Exported so the rule itself is tested. */
export function problemsIn(source) {
  const code = stripProse(source)
  const problems = []

  // Import specifiers are string literals, so they need the comment-only pass.
  const withoutComments = stripProse(source, { keepStrings: true })

  for (const match of withoutComments.matchAll(/(?:import|from)\s+['"]([^'"]+)['"]/g)) {
    const specifier = match[1]
    if (FORBIDDEN.some((pattern) => pattern.test(specifier))) {
      problems.push(`imports '${specifier}'`)
    }
  }

  for (const global of DOM_GLOBALS) {
    const pattern = new RegExp(`(?<![.\\w$])${global}\\s*[.\\[(]`)
    if (pattern.test(code)) problems.push(`uses '${global}'`)
  }

  return problems
}

/**
 * ADR-0006, and the same rule for the SCADA station: the MES is a different
 * computer with a different owner, and a supervisor is not a controller. The
 * only thing they share with the tool is Tags, so these files may read the
 * values they are given, and they may not reach into the Station: one runtime
 * import would hand them the Cell, the mechanisms and every Tag.
 *
 * Type-only imports are fine. A type is not a back door.
 */
export function mesProblemsIn(source) {
  const code = stripProse(source, { keepStrings: true })
  const problems = []
  const statements = [
    ...code.matchAll(/import\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/g),
    ...code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm),
    ...code.matchAll(/export\s+[^'"]*?from\s+['"]([^'"]+)['"]/g),
  ]
  for (const statement of statements) {
    const isTypeOnly = statement[1]?.trim() === 'type'
    const specifier = statement[2] ?? statement[1]
    if (isTypeOnly || typeof specifier !== 'string') continue
    if (/(^|\/)station(\/|$)/.test(specifier)) problems.push(`imports the Station at runtime ('${specifier}')`)
  }
  return problems
}

/** Panels that sit above the Station and read Tags: a host and a SCADA station. */
const SUPERVISOR_FILES = [
  'src/app/MESPanel.tsx',
  'src/app/SCADAPanel.tsx',
  'src/app/AlarmBanner.tsx',
  'src/app/scada.ts',
]

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...walk(path))
    else if (path.endsWith('.ts') || path.endsWith('.tsx')) out.push(path)
  }
  return out
}

function main() {
  const problems = []
  for (const file of walk(STATION)) {
    for (const problem of problemsIn(readFileSync(file, 'utf8'))) {
      problems.push(`${relative(ROOT, file)}: ${problem}`)
    }
  }

  for (const file of SUPERVISOR_FILES) {
    for (const problem of mesProblemsIn(readFileSync(join(ROOT, file), 'utf8'))) {
      problems.push(`${file}: ${problem}`)
    }
  }

  if (problems.length > 0) {
    console.error('Layer rule violated (ADR-0001: the Station must stay headless):')
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exit(1)
  }
  console.log('Layer rule OK: src/station is headless, and the MES and SCADA panels cannot reach it.')
}

if (import.meta.url === `file://${process.argv[1]}`) main()
