import {
  addElement,
  addRung,
  defaultParams,
  FLOW_FBS,
  flowOf,
  newBox,
  newBranch,
  newCoil,
  newContact,
  removeElement,
  removeRung,
  replaceElement,
  setRungComment,
  uniqueInstance,
  type Box,
  type Branch,
  type CoilMode,
  type Condition,
  type ElementPower,
  type FbType,
  type LadderDocument,
  type LadderElement,
  type LadderPath,
  type RungPower,
  type TagDecl,
} from '../station'

export interface LadderEditorProps {
  readonly doc: LadderDocument
  /** Power flow read from the Scan on screen, or null before the first reading. */
  readonly power: readonly RungPower[] | null
  readonly tags: readonly TagDecl[]
  /** The Structured Text these rungs lower to, or null when they do not lower. */
  readonly lowered: string | null
  readonly onChange: (doc: LadderDocument) => void
}

const chipClass = (kind: string, powered: boolean): string =>
  `ladder__elem ladder__elem--${kind}${powered ? ' ladder__elem--on' : ''}`

/** What the "Add…" menu can put in a rung. A coil goes at the end; everything else in front of it. */
const ADD_CHOICES: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'no', label: 'contact ┤ ├ (normally open)' },
  { value: 'nc', label: 'contact ┤/├ (normally closed)' },
  { value: 'branch', label: 'parallel branch' },
  { value: 'coil', label: 'coil ( )' },
  { value: 'set', label: 'coil (S) set' },
  { value: 'reset', label: 'coil (R) reset' },
  ...FLOW_FBS.map((fb) => ({ value: `box:${fb}`, label: `${fb} block` })),
]

function makeElement(doc: LadderDocument, choice: string): LadderElement | null {
  if (choice === 'no') return newContact()
  if (choice === 'nc') return newContact('', true)
  if (choice === 'branch') return newBranch()
  if (choice === 'coil' || choice === 'set' || choice === 'reset') return newCoil('', choice)
  if (choice.startsWith('box:')) {
    const fb = choice.slice(4) as FbType
    return newBox(fb, uniqueInstance(doc, fb))
  }
  return null
}

/** A box's parameters are the block's own list: the rung wires the input, the learner sets the rest. */
const withParam = (box: Box, name: string, value: string): Box => ({
  ...box,
  params: defaultParams(box.fb).map((param) => ({
    name: param.name,
    value: param.name === name ? value : (box.params.find((item) => item.name === param.name)?.value ?? ''),
  })),
})

export function LadderEditor({ doc, power, tags, lowered, onChange }: LadderEditorProps) {
  // Only BOOL Tags are offered, because a contact is a question with a yes or a
  // no. A block member (`DoorTimer.Q`) is not a Tag and is typed, not picked.
  const boolTags = tags
    .filter((tag) => tag.type === 'BOOL' && tag.arrayLength === undefined && tag.hidden !== true)
    .map((tag) => tag.name)

  const conditionChip = (
    condition: Condition,
    flow: ElementPower | undefined,
    replace: (next: Condition) => void,
    onRemove: (() => void) | null,
  ) => {
    if (condition.kind === 'contact') {
      return (
        <span className={chipClass('contact', flow?.powered === true)}>
          <button
            className="ladder__kind"
            title={
              condition.negated
                ? 'Normally closed: conducts while the Tag is FALSE. Press to make it normally open.'
                : 'Normally open: conducts while the Tag is TRUE. Press to make it normally closed.'
            }
            onClick={() => replace({ ...condition, negated: !condition.negated })}
          >
            {condition.negated ? '┤/├' : '┤ ├'}
          </button>
          <input
            className="ladder__tag"
            list="ladder-tags"
            value={condition.tag}
            placeholder="Tag"
            spellCheck={false}
            aria-label="Contact Tag"
            onChange={(event) => replace({ ...condition, tag: event.target.value })}
          />
          {onRemove !== null && (
            <button className="ladder__x" title="Remove this contact" onClick={onRemove}>
              ×
            </button>
          )}
        </span>
      )
    }
    return (
      <span className={chipClass('branch', flow?.powered === true)}>
        <span className="ladder__paths">
          {condition.paths.map((path, pathIndex) => (
            <span className="ladder__path" key={pathIndex}>
              {path.map((item, itemIndex) =>
                conditionChip(
                  item,
                  flow?.paths?.[pathIndex]?.[itemIndex],
                  (next) =>
                    replace({
                      ...condition,
                      paths: condition.paths.map((existing, index) =>
                        index === pathIndex ? existing.map((inner, position) => (position === itemIndex ? next : inner)) : existing,
                      ),
                    }),
                  null,
                ),
              )}
            </span>
          ))}
        </span>
      </span>
    )
  }

  const branchChip = (branch: Branch, flow: ElementPower | undefined, rungIndex: number, elementIndex: number) => {
    const setPaths = (paths: readonly LadderPath[]): void =>
      onChange(replaceElement(doc, rungIndex, elementIndex, { ...branch, paths }))

    return (
      <span className={chipClass('branch', flow?.powered === true)}>
        <span className="ladder__paths">
          {branch.paths.map((path, pathIndex) => (
            <span className="ladder__path" key={pathIndex}>
              {path.map((item, itemIndex) =>
                conditionChip(
                  item,
                  flow?.paths?.[pathIndex]?.[itemIndex],
                  (next) =>
                    setPaths(
                      branch.paths.map((existing, index) =>
                        index === pathIndex ? existing.map((inner, position) => (position === itemIndex ? next : inner)) : existing,
                      ),
                    ),
                  path.length > 1
                    ? () => setPaths(branch.paths.map((existing, index) => (index === pathIndex ? existing.filter((_, position) => position !== itemIndex) : existing)))
                    : null,
                ),
              )}
              <button
                className="ladder__tiny"
                title="Add a contact in series on this path"
                onClick={() => setPaths(branch.paths.map((existing, index) => (index === pathIndex ? [...existing, newContact()] : existing)))}
              >
                +
              </button>
              {branch.paths.length > 1 && (
                <button
                  className="ladder__x"
                  title="Remove this path"
                  onClick={() => setPaths(branch.paths.filter((_, index) => index !== pathIndex))}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </span>
        <span className="ladder__branch-foot">
          <button className="ladder__tiny" title="Add a path in parallel" onClick={() => setPaths([...branch.paths, [newContact()]])}>
            + parallel
          </button>
          <button className="ladder__x" title="Remove this branch" onClick={() => onChange(removeElement(doc, rungIndex, elementIndex))}>
            ×
          </button>
        </span>
      </span>
    )
  }

  const boxChip = (element: Box, flow: ElementPower | undefined, rungIndex: number, elementIndex: number) => {
    const wiring = flowOf(element.fb)
    return (
      <span
        className={chipClass('box', flow?.powered === true)}
        title={wiring === undefined ? undefined : `The rung feeds ${wiring.flowIn} and carries on from ${wiring.flowOut}.`}
      >
        <span className="ladder__fb">{element.fb}</span>
        <input
          className="ladder__inst"
          value={element.instance}
          placeholder="Instance"
          spellCheck={false}
          aria-label={`${element.fb} instance name`}
          onChange={(event) => onChange(replaceElement(doc, rungIndex, elementIndex, { ...element, instance: event.target.value }))}
        />
        {defaultParams(element.fb).map(({ name }) => (
          <label className="ladder__param" key={name}>
            {name}
            <input
              value={element.params.find((param) => param.name === name)?.value ?? ''}
              spellCheck={false}
              aria-label={`${element.instance} ${name}`}
              onChange={(event) => onChange(replaceElement(doc, rungIndex, elementIndex, withParam(element, name, event.target.value)))}
            />
          </label>
        ))}
        <button className="ladder__x" title="Remove this block" onClick={() => onChange(removeElement(doc, rungIndex, elementIndex))}>
          ×
        </button>
      </span>
    )
  }

  const elementChip = (element: LadderElement, flow: ElementPower | undefined, rungIndex: number, elementIndex: number) => {
    if (element.kind === 'contact') {
      return conditionChip(
        element,
        flow,
        (next) => onChange(replaceElement(doc, rungIndex, elementIndex, next)),
        () => onChange(removeElement(doc, rungIndex, elementIndex)),
      )
    }
    if (element.kind === 'branch') return branchChip(element, flow, rungIndex, elementIndex)
    if (element.kind === 'coil') {
      return (
        <span className={chipClass('coil', flow?.powered === true)}>
          <select
            className="ladder__mode"
            value={element.mode}
            aria-label="Coil kind"
            title="( ) writes the power flow every Scan; (S) and (R) only write when powered, so they remember."
            onChange={(event) =>
              onChange(replaceElement(doc, rungIndex, elementIndex, { ...element, mode: event.target.value as CoilMode }))
            }
          >
            <option value="coil">( )</option>
            <option value="set">(S)</option>
            <option value="reset">(R)</option>
          </select>
          <input
            className="ladder__tag"
            list="ladder-tags"
            value={element.tag}
            placeholder="Tag"
            spellCheck={false}
            aria-label="Coil Tag"
            onChange={(event) => onChange(replaceElement(doc, rungIndex, elementIndex, { ...element, tag: event.target.value }))}
          />
          <button className="ladder__x" title="Remove this coil" onClick={() => onChange(removeElement(doc, rungIndex, elementIndex))}>
            ×
          </button>
        </span>
      )
    }
    return boxChip(element, flow, rungIndex, elementIndex)
  }

  return (
    <div className="ladder">
      <datalist id="ladder-tags">
        {boolTags.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {doc.rungs.map((rung, rungIndex) => {
        const rungPower = power?.[rungIndex]
        return (
          <article className="rung" key={rung.id}>
            <header className="rung__head">
              <span className="rung__no">Rung {rungIndex + 1}</span>
              <input
                className="rung__comment"
                value={rung.comment}
                placeholder="what this rung is for"
                onChange={(event) => onChange(setRungComment(doc, rungIndex, event.target.value))}
              />
              <button className="ladder__x" title="Delete this rung" onClick={() => onChange(removeRung(doc, rungIndex))}>
                ×
              </button>
            </header>
            <div className="rung__rail">
              <span className="rail" aria-hidden="true" />
              <div className="rung__chain">
                {rung.elements.map((element, elementIndex) => (
                  <span
                    className={rungPower?.elements[elementIndex]?.powered === true ? 'rung__slot rung__slot--on' : 'rung__slot'}
                    key={elementIndex}
                  >
                    {elementChip(element, rungPower?.elements[elementIndex], rungIndex, elementIndex)}
                  </span>
                ))}
                {rung.elements.length === 0 && <span className="rung__empty">empty rung</span>}
              </div>
              <span className="rail" aria-hidden="true" />
            </div>
            <footer className="rung__foot">
              <select
                value=""
                aria-label={`Add to rung ${rungIndex + 1}`}
                onChange={(event) => {
                  const element = makeElement(doc, event.target.value)
                  if (element !== null) onChange(addElement(doc, rungIndex, element))
                }}
              >
                <option value="">Add…</option>
                {ADD_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </footer>
          </article>
        )
      })}

      <div className="ladder__foot">
        <button onClick={() => onChange(addRung(doc))}>+ Rung</button>
        {lowered !== null && (
          <details className="ladder__lowered">
            <summary>Lowered Structured Text</summary>
            <pre>{lowered}</pre>
          </details>
        )}
      </div>
    </div>
  )
}
