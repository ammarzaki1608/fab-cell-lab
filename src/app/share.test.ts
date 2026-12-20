import { describe, expect, it } from 'vitest'
import { decodeProgram, encodeProgram, MAX_ENCODED_LENGTH, programFromHash, shareUrl } from './share'

const PROGRAM = `// Lab 1 — EFEM door interlock
VAR
  Press : R_TRIG;
END_VAR
Press(CLK := OpenBtn AND RobotHome AND NOT TransferActive);
IF Press.Q THEN DoorOpenCmd := TRUE; END_IF;
`

describe('a Program in a link', () => {
  it('survives a round trip through the hash', () => {
    const link = shareUrl(PROGRAM, 'https://example.test/fab-cell-lab/')
    expect(link.startsWith('https://example.test/fab-cell-lab/#p=')).toBe(true)
    expect(programFromHash(new URL(link).hash)).toBe(PROGRAM)
  })

  it('carries characters that are not ASCII', () => {
    const source = `(* 300 mm · µm — door interlock *) DoorOpenCmd := OpenBtn;`
    expect(decodeProgram(encodeProgram(source))).toBe(source)
  })

  it('uses only characters that are safe in a URL', () => {
    const encoded = encodeProgram(PROGRAM)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(encoded).not.toMatch(/[+/=]/)
  })

  it('replaces an older hash rather than appending to it', () => {
    const link = shareUrl('DoorOpenCmd := TRUE;', 'https://example.test/fab-cell-lab/?x=1#p=stale')
    const url = new URL(link)
    expect(url.search).toBe('?x=1')
    expect(programFromHash(url.hash)).toBe('DoorOpenCmd := TRUE;')
    expect(url.hash.split('p=')).toHaveLength(2)
  })

  it('ignores a hash that is not a shared Program', () => {
    expect(programFromHash('')).toBeNull()
    expect(programFromHash('#')).toBeNull()
    expect(programFromHash('#p=')).toBeNull()
    expect(programFromHash('#lab-2')).toBeNull()
    expect(programFromHash('p=abc')).toBeNull()
    expect(programFromHash('#P=abc')).toBeNull()
  })

  it('refuses text that is not a base64url Program instead of throwing', () => {
    expect(decodeProgram('not base64!')).toBeNull()
    expect(decodeProgram('a')).toBeNull()
    // Valid base64url that is not valid UTF-8: a lone continuation byte.
    expect(decodeProgram('_w')).toBeNull()
    expect(decodeProgram('A'.repeat(MAX_ENCODED_LENGTH + 1))).toBeNull()
  })
})
