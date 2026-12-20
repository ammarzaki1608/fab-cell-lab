import { useState } from 'react'
import { shareUrl } from './share'

export interface ShareLinkProps {
  readonly program: string | null
  /** True when this Sandbox session came in on a shared link. */
  readonly openedFromLink: boolean
}

/**
 * A Program as a link.
 *
 * The Program is written into the URL's hash, which never leaves the browser:
 * the link is the whole mechanism, and the link always opens in the Sandbox so
 * a stranger's Program cannot land in somebody's Lab progress. Copying is a
 * convenience; the field is there so the link is still usable when the browser
 * refuses the clipboard.
 */
export function ShareLink({ program, openedFromLink }: ShareLinkProps) {
  const [link, setLink] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const make = () => {
    if (program === null) return
    const url = shareUrl(program, window.location.href)
    setLink(url)
    try {
      const copy = navigator.clipboard?.writeText(url)
      if (copy === undefined) {
        setNote('Select the link above and copy it.')
        return
      }
      copy.then(
        () => setNote('Copied. The link opens this Program in the Sandbox, on any machine.'),
        () => setNote('The browser would not copy it: select the link above and copy it yourself.'),
      )
    } catch {
      setNote('The browser would not copy it: select the link above and copy it yourself.')
    }
  }

  return (
    <section className="share">
      <div className="share__row">
        <button onClick={make} disabled={program === null} title="Put this Program in a link anyone can open">
          Copy link to this Program
        </button>
        {openedFromLink && <span className="share__from">opened from a shared link</span>}
      </div>
      {link !== null && (
        <input
          className="share__link"
          readOnly
          value={link}
          aria-label="Link to this Program"
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
      {note !== null && <p className="share__note">{note}</p>}
    </section>
  )
}
