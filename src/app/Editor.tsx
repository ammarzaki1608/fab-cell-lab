import { useMemo } from 'react'
import type { Diagnostic } from '../station'
import { segments } from './highlight'

interface Props {
  readonly source: string
  readonly diagnostics: readonly Diagnostic[]
  readonly onChange: (source: string) => void
  readonly onLoad: () => void
}

export function Editor({ source, diagnostics, onChange, onLoad }: Props) {
  const painted = useMemo(() => segments(source, diagnostics), [source, diagnostics])

  return (
    <div className="editor-shell">
      <pre className="editor-highlight" aria-hidden="true">
        {painted.map((segment, index) => (
          <span key={index} className={segment.cls}>
            {segment.text}
          </span>
        ))}
        {'\n'}
      </pre>
      <textarea
        className="editor-input"
        value={source}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            onLoad()
          }
        }}
        aria-label="Structured Text program"
      />
    </div>
  )
}
