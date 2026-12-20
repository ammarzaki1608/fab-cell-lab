/**
 * A Program in a link.
 *
 * The Program is text, and it is the only thing a link has to carry: the Cell is
 * the same Cell, the checker is the same checker, and opening a link always
 * lands in the Sandbox, so no Lab's saved progress can be overwritten by
 * somebody else's Program.
 *
 * The encoding is UTF-8 → base64url in the hash (`#p=…`), with no compression:
 * a Program is a few kilobytes and a readable hash is one you can see is yours.
 * The hash never reaches a server, which is why the whole thing works on a
 * static site.
 */

const HASH_KEY = 'p='
/** Longer than any hand-written Program: refuse to decode it rather than hang. */
export const MAX_ENCODED_LENGTH = 64_000

const ALPHABET = /^[A-Za-z0-9_-]+$/

export function encodeProgram(source: string): string {
  const bytes = new TextEncoder().encode(source)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The Program a link carries, or null if the text is not one. Untrusted input. */
export function decodeProgram(encoded: string): string | null {
  if (encoded.length === 0 || encoded.length > MAX_ENCODED_LENGTH) return null
  if (!ALPHABET.test(encoded)) return null
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Read a shared Program out of `location.hash`, or null when the hash is not a link. */
export function programFromHash(hash: string): string | null {
  if (!hash.startsWith('#')) return null
  const body = hash.slice(1)
  if (!body.startsWith(HASH_KEY)) return null
  return decodeProgram(body.slice(HASH_KEY.length))
}

/** The link to hand someone: this page, this Program, nothing else carried over. */
export function shareUrl(source: string, href: string): string {
  const url = new URL(href)
  url.hash = `${HASH_KEY}${encodeProgram(source)}`
  return url.toString()
}
