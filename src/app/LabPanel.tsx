import { useState } from 'react'
import { gradeLab, labLabel, type Lab, type LabCase, type LabGrade } from '../station'

export interface LabPanelProps {
  readonly lab: Lab
  readonly source: string
  readonly passedIds: readonly string[]
  readonly onPassed: (ids: readonly string[]) => void
  readonly onReplay: (testCase: LabCase) => void
  readonly onLoadStarting: () => void
  readonly onWatchReference: () => void
  /** Why the Autograder cannot run right now — a ladder that does not lower, for one. */
  readonly blocked?: string | undefined
}

export function LabPanel(props: LabPanelProps) {
  const { lab, source, passedIds, onPassed, onReplay, onLoadStarting, onWatchReference, blocked } = props
  const [grade, setGrade] = useState<LabGrade | null>(null)
  // The Sandbox is a Lab with no Test Cases, so the Autograder has nothing to
  // say about it and says so by not being offered.
  const graded = lab.cases.length > 0

  const run = () => {
    const result = gradeLab(lab, source)
    setGrade(result)
    const nowPassed = result.cases.filter((item) => item.passed).map((item) => item.id)
    onPassed([...new Set([...passedIds, ...nowPassed])])
  }

  return (
    <section className="lab">
      <h2 className="lab__title">{labLabel(lab)}</h2>
      <ul className="lab__brief">
        {lab.briefing.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
      <details className="lab__tags">
        <summary>Tags this Lab gives you ({lab.allowedTags.length})</summary>
        <p>{lab.allowedTags.join(' · ')}</p>
      </details>

      <div className="lab__actions">
        {graded && (
          <button className="primary" onClick={run} disabled={blocked !== undefined} title={blocked}>
            Run Autograder
          </button>
        )}
        <button onClick={onLoadStarting}>{graded ? 'Starting Program' : 'Load the worked Program'}</button>
        {graded && (
          <button className="lab__watch" onClick={onWatchReference}>
            Watch the reference run
          </button>
        )}
      </div>
      {blocked !== undefined && graded && <p className="lab__blocked">{blocked}</p>}
      {graded && lab.cases[0] !== undefined && (
        <p className="lab__hint">
          New here? <strong>Watch the reference run</strong> loads the worked solution and plays{' '}
          <em>{lab.cases[0].title}</em> in the 3D view at half speed.
        </p>
      )}
      {!graded && (
        <p className="lab__hint">
          Nothing here is graded: no Test Cases, no pass, and nothing written to a Lab&rsquo;s progress.
        </p>
      )}

      {grade && (
        <div className="grade" aria-live="polite">
          <p className={grade.passed ? 'grade__verdict grade__verdict--pass' : 'grade__verdict grade__verdict--fail'}>
            {grade.diagnostics
              ? 'The Program did not load, so no Test Case could run.'
              : grade.passed
                ? `All ${grade.cases.length} Test Cases pass.`
                : `${grade.cases.filter((item) => !item.passed).length} of ${grade.cases.length} Test Cases failing.`}
          </p>

          {grade.diagnostics && (
            <ul className="diagnostics">
              {grade.diagnostics.map((diagnostic, index) => (
                <li key={index}>
                  <span className="where">
                    {diagnostic.line}:{diagnostic.column}
                  </span>{' '}
                  {diagnostic.message}
                </li>
              ))}
            </ul>
          )}

          <ol className="cases">
            {grade.cases.map((result) => {
              const testCase = lab.cases.find((item) => item.id === result.id)!
              const everPassed = passedIds.includes(result.id)
              return (
                <li key={result.id} className={result.passed ? 'case case--pass' : 'case case--fail'}>
                  <div className="case__head">
                    <span className="case__mark">{result.passed ? '✓' : '✗'}</span>
                    <span className="case__title">{result.title}</span>
                    {!result.passed && everPassed && <span className="badge">passed before</span>}
                  </div>
                  <p className="case__teaches">{testCase.teaches}</p>
                  {result.failure && (
                    <div className="case__failure">
                      <p>
                        <span className="where">Scan {result.failure.scan}</span> ·{' '}
                        <code>{result.failure.tag}</code> expected <strong>{result.failure.expected}</strong>, got{' '}
                        <strong>{result.failure.actual}</strong>
                      </p>
                      <p className="case__why">{result.failure.message}</p>
                      <button onClick={() => onReplay(testCase)}>Replay in the Cell</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}
