import { describe, expect, it } from 'vitest'
import { decodeEntityAt } from '../../src/inline/entities'

// character references, §2.5. numeric clamping rules (0, out-of-range and
// surrogates all become U+FFFD) and the named table with its exact-run
// semantics live here.

describe('decodeEntityAt numeric references', () => {
  it('decodes decimal and hex (both cases)', () => {
    expect(decodeEntityAt('&#65;', 0)).toEqual({ value: 'A', end: 5 })
    expect(decodeEntityAt('&#x41;', 0)).toEqual({ value: 'A', end: 6 })
    expect(decodeEntityAt('&#X41;', 0)?.value).toBe('A')
    expect(decodeEntityAt('&#x1F600;', 0)?.value).toBe('😀')
    // lowercase hex digits take the a-f branch
    expect(decodeEntityAt('&#xab;', 0)?.value).toBe('«')
  })

  it('clamps 0, out-of-range and surrogate code points to U+FFFD', () => {
    expect(decodeEntityAt('&#0;', 0)?.value).toBe('\uFFFD')
    expect(decodeEntityAt('&#x110000;', 0)?.value).toBe('\uFFFD')
    expect(decodeEntityAt('&#xD800;', 0)?.value).toBe('\uFFFD')
    // U+FFFD itself is a normal, encodable code point
    expect(decodeEntityAt('&#xFFFD;', 0)?.value).toBe('\uFFFD')
  })

  it('requires the semicolon and at least one digit', () => {
    expect(decodeEntityAt('&#65', 0)).toBeNull()
    expect(decodeEntityAt('&#;', 0)).toBeNull()
    expect(decodeEntityAt('&#', 0)).toBeNull()
    expect(decodeEntityAt('&#x;', 0)).toBeNull()
  })

  it('enforces the digit count limits (6 hex / 7 decimal)', () => {
    expect(decodeEntityAt('&#x000041;', 0)?.value).toBe('A')
    expect(decodeEntityAt('&#x0000041;', 0)).toBeNull()
    expect(decodeEntityAt('&#0000041;', 0)?.value).toBe(')')
    expect(decodeEntityAt('&#00000041;', 0)).toBeNull()
  })

  it('stops at the first non-hex character', () => {
    expect(decodeEntityAt('&#x4G;', 0)).toBeNull()
  })
})

describe('decodeEntityAt named references', () => {
  it('decodes a named reference', () => {
    expect(decodeEntityAt('&amp;', 0)).toEqual({ value: '&', end: 5 })
    expect(decodeEntityAt('&Aacute;', 0)?.value).toBe('Á')
  })

  it('an unknown name or missing semicolon is not an entity', () => {
    expect(decodeEntityAt('&nope;', 0)).toBeNull()
    expect(decodeEntityAt('&amp', 0)).toBeNull()
    expect(decodeEntityAt('&;', 0)).toBeNull()
  })

  it('a bare ampersand before non-alphanumerics is not an entity', () => {
    expect(decodeEntityAt('& <', 0)).toBeNull()
    expect(decodeEntityAt('&', 0)).toBeNull()
  })
})
