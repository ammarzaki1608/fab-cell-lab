import type { FbType } from '../types'
import { flowOf } from './flow'
import type { Condition, LadderDocument, Rung } from './types'

/**
 * Ladder lowers to Structured Text.
 *
 * This is the whole of the ladder front end: a pure function from a diagram to
 * the text of the Program it pictures. Nothing here scans, evaluates or keeps
 * state — the lowered text goes through `compileProgram` and the one scan engine
 * like any Program a learner typed, so the checker, the Autograder and the Cell
 * cannot tell a rung from a line.
 *
 * The rules of the transcription are the rules of a rung:
 * - contacts in series are `AND`, paths in parallel are `OR`;
 * - the power that reaches a coil becomes its value: `Coil := <power>`;
 * - a set or reset coil only writes when powered — `IF <power> THEN … := TRUE; END_IF`;
 * - a block box is called with its input wired to the power on its left, and the
 *   power continues from its output member.
 */

export interface LadderDiagnostic {
  /** The rung the problem is in, counted from zero. */
  readonly rungIndex: number
  readonly rungId: string
  readonly message: string
}

/** Which lines of the lowered text came from which rung, so a checker error can be pointed at a rung. */
export interface RungSpan {
  readonly rungIndex: number
  readonly rungId: string
  readonly fromLine: number
  readonly toLine: number
}

export type LowerResult =
  | { readonly ok: true; readonly source: string; readonly spans: readonly RungSpan[] }
  | { readonly ok: false; readonly diagnostics: readonly LadderDiagnostic[] }

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Inline text has to survive being put inside an ST comment or an expression. */
const flatten = (text: string): string => text.replace(/\*\)/g, '* )').replace(/\s+/g, ' ').trim()

interface Context {
  readonly reject: (message: string) => void
  readonly declare: (name: string, fb: FbType) => void
}

const contactExpr = (tag: string, negated: boolean): string => {
  const name = flatten(tag)
  return negated ? `NOT ${name}` : name
}

/** The expression for one condition — a contact, or a branch of paths joined by OR. */
function conditionExpr(condition: Condition, ctx: Context): string {
  if (condition.kind === 'contact') {
    if (flatten(condition.tag) === '') {
      ctx.reject('has a contact with no Tag in it: a contact reads one BOOL.')
      return 'FALSE'
    }
    return contactExpr(condition.tag, condition.negated)
  }
  if (condition.paths.length === 0) {
    ctx.reject('has a branch with no paths in it. A branch in parallel needs at least one path.')
    return 'FALSE'
  }
  const paths = condition.paths.map((path) => {
    if (path.length === 0) {
      ctx.reject(
        'has an empty parallel path. A path with nothing in it conducts always, which short-circuits the rest of the rung.',
      )
      return 'TRUE'
    }
    return path.map((item) => conditionExpr(item, ctx)).join(' AND ')
  })
  return `(${paths.join(' OR ')})`
}

function lowerRung(rung: Rung, ctx: Context): string[] {
  if (rung.elements.length === 0) {
    ctx.reject('is empty. Give it a contact and a coil, or delete it.')
    return []
  }

  const statements: string[] = []
  /** Power flow so far, as an expression; null is the bare left rail. */
  let flow: string | null = null
  let commanded = false

  for (const [position, element] of rung.elements.entries()) {
    const last = position === rung.elements.length - 1

    if (element.kind === 'contact' || element.kind === 'branch') {
      const expr = conditionExpr(element, ctx)
      flow = flow === null ? expr : `${flow} AND ${expr}`
      continue
    }

    commanded = true

    if (element.kind === 'coil') {
      const tag = flatten(element.tag)
      if (tag === '') {
        ctx.reject('has a coil with no Tag in it: a coil writes one BOOL.')
        continue
      }
      if (!last) {
        ctx.reject(
          `has a coil part way along the rung (element ${position + 1}), and a coil ends a rung. Move it to the end, or make what follows a rung of its own.`,
        )
      }
      const power = flow ?? 'TRUE'
      if (element.mode === 'coil') statements.push(`${tag} := ${power};`)
      else statements.push(`IF ${power} THEN ${tag} := ${element.mode === 'set' ? 'TRUE' : 'FALSE'}; END_IF;`)
      flow = null
      continue
    }

    const flowInfo = flowOf(element.fb)
    if (flowInfo === undefined) {
      ctx.reject(
        `has a ${element.fb} block in a rung, and a ${element.fb} has no Q output to carry power onward. An analog loop is Structured Text: a number, not a current.`,
      )
      continue
    }
    const name = flatten(element.instance)
    if (name === '') {
      ctx.reject(
        `has a ${element.fb} block with no instance name. The name is what remembers the block's state from one Scan to the next.`,
      )
      continue
    }
    if (!IDENTIFIER.test(name)) {
      ctx.reject(`has an instance name '${name}' that is not one word: letters, digits and underscores, not starting with a digit.`)
      continue
    }
    ctx.declare(name, element.fb)
    const args = [`${flowInfo.flowIn} := ${flow ?? 'TRUE'}`]
    for (const param of element.params) {
      const value = flatten(param.value)
      if (param.name === flowInfo.flowIn || value === '') continue
      args.push(`${param.name} := ${value}`)
    }
    statements.push(`${name}(${args.join(', ')});`)
    flow = `${name}.${flowInfo.flowOut}`
  }

  if (!commanded) {
    ctx.reject('measures something and does nothing with it: there is no coil or block at the end. End the rung with one.')
  }
  return statements
}

export function lowerLadder(doc: LadderDocument): LowerResult {
  const diagnostics: LadderDiagnostic[] = []
  const declared = new Map<string, FbType>()
  const instances: { name: string; fb: FbType }[] = []

  const bodies = doc.rungs.map((rung, rungIndex) => {
    const ctx: Context = {
      reject: (message) => diagnostics.push({ rungIndex, rungId: rung.id, message }),
      declare: (name, fb) => {
        const key = name.toUpperCase()
        const existing = declared.get(key)
        if (existing === undefined) {
          declared.set(key, fb)
          instances.push({ name, fb })
        } else if (existing !== fb) {
          diagnostics.push({
            rungIndex,
            rungId: rung.id,
            message: `uses the instance '${name}' as a ${fb}, but an earlier rung declared it as ${existing === 'R_TRIG' || existing === 'F_TRIG' ? 'an' : 'a'} ${existing}. One name, one block.`,
          })
        }
      },
    }
    return lowerRung(rung, ctx)
  })

  if (diagnostics.length > 0) return { ok: false, diagnostics }

  const lines: string[] = ['(* Lowered from ladder. Edit the rungs: this text is what they mean. *)']
  if (instances.length > 0) {
    lines.push('VAR')
    for (const instance of instances) lines.push(`  ${instance.name} : ${instance.fb};`)
    lines.push('END_VAR')
  }

  const spans: RungSpan[] = []
  doc.rungs.forEach((rung, rungIndex) => {
    lines.push('')
    const fromLine = lines.length + 1
    const comment = flatten(rung.comment)
    lines.push(`(* Rung ${rungIndex + 1}${comment === '' ? '' : ` · ${comment}`} *)`)
    const body = bodies[rungIndex] ?? []
    for (const statement of body) {
      // One statement per line: a diagnostic that lands on it can be pointed at
      // the rung it came from instead of at an expression nobody wrote.
      lines.push(statement)
    }
    spans.push({ rungIndex, rungId: rung.id, fromLine, toLine: Math.max(fromLine, lines.length) })
  })

  return { ok: true, source: `${lines.join('\n')}\n`, spans }
}

/** The rung a line of the lowered text came from, or null for the header and the VAR block. */
export function rungOfLine(spans: readonly RungSpan[], line: number): RungSpan | null {
  return spans.find((span) => line >= span.fromLine && line <= span.toLine) ?? null
}
