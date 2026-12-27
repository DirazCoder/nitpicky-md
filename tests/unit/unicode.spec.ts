import { describe, expect, it } from 'vitest'
import {
  codePointAt,
  foldCase,
  isAsciiLetter,
  isAsciiPunctuation,
  isDigit,
  isUnicodePunctuationCp,
  isUnicodeWhitespaceCp,
} from '../../src/unicode'

// unicode predicates: §2.2 whitespace, punctuation tables, ascii helpers, and
// full case folding with the CaseFolding.txt overrides. these run on every
// delimiter decision, so each edge deserves a pinned test.

describe('isUnicodeWhitespaceCp', () => {
  it('accepts the ascii whitespace the spec names (\\t \\n \\f \\r)', () => {
    expect(isUnicodeWhitespaceCp(0x09)).toBe(true)
    expect(isUnicodeWhitespaceCp(0x0a)).toBe(true)
    // 0x0b vertical tab is deliberately NOT spec whitespace
    expect(isUnicodeWhitespaceCp(0x0b)).toBe(false)
    expect(isUnicodeWhitespaceCp(0x0c)).toBe(true)
    expect(isUnicodeWhitespaceCp(0x0d)).toBe(true)
  })

  it('accepts Zs separators and rejects non-Zs lookalikes', () => {
    expect(isUnicodeWhitespaceCp(0x00a0)).toBe(true) // nbsp (Zs)
    expect(isUnicodeWhitespaceCp(0x3000)).toBe(true) // ideographic space (Zs)
    expect(isUnicodeWhitespaceCp(0x2000)).toBe(true)
    expect(isUnicodeWhitespaceCp(0x2028)).toBe(false) // line separator is Zl, not Zs
    expect(isUnicodeWhitespaceCp(0x0061)).toBe(false)
  })
})

describe('isUnicodePunctuationCp', () => {
  it('covers ascii punctuation', () => {
    expect(isUnicodePunctuationCp(0x21)).toBe(true) // !
    expect(isUnicodePunctuationCp(0x7e)).toBe(true) // ~
    expect(isUnicodePunctuationCp(0x30)).toBe(false) // 0
  })

  it('covers non-ascii punctuation and the astral ranges', () => {
    expect(isUnicodePunctuationCp(0x00bf)).toBe(true) // ¿
    expect(isUnicodePunctuationCp(0x2018)).toBe(true) // ‘
    // 0.31.2 folds the symbol categories into "unicode punctuation" for
    // flanking, so emoji count as punctuation here
    expect(isUnicodePunctuationCp(0x1f6d1)).toBe(true) // STOP SIGN
    expect(isUnicodePunctuationCp(0x1f600)).toBe(true) // 😀 (So, in the table)
    expect(isUnicodePunctuationCp(0x1f9c0)).toBe(true) // 🧀 (inside a symbol range)
  })

  it('binary-searches below the first and above the last range', () => {
    expect(isUnicodePunctuationCp(0x00)).toBe(false)
    expect(isUnicodePunctuationCp(0x10ffff)).toBe(false)
  })
})

describe('ascii helpers', () => {
  it('isAsciiPunctuation matches the §2.5 set exactly', () => {
    expect(isAsciiPunctuation('!')).toBe(true)
    expect(isAsciiPunctuation('/')).toBe(true)
    expect(isAsciiPunctuation(':')).toBe(true)
    expect(isAsciiPunctuation('@')).toBe(true)
    expect(isAsciiPunctuation('[')).toBe(true)
    expect(isAsciiPunctuation('`')).toBe(true)
    expect(isAsciiPunctuation('{')).toBe(true)
    expect(isAsciiPunctuation('~')).toBe(true)
    expect(isAsciiPunctuation(' ')).toBe(false)
    expect(isAsciiPunctuation('a')).toBe(false)
    expect(isAsciiPunctuation('0')).toBe(false)
  })

  it('isAsciiLetter and isDigit', () => {
    expect(isAsciiLetter('a')).toBe(true)
    expect(isAsciiLetter('Z')).toBe(true)
    expect(isAsciiLetter('é')).toBe(false)
    expect(isDigit('0')).toBe(true)
    expect(isDigit('9')).toBe(true)
    // just outside the digit range on both sides
    expect(isDigit('/')).toBe(false)
    expect(isDigit(':')).toBe(false)
    expect(isDigit('a')).toBe(false)
    expect(isDigit('')).toBe(false)
  })
})

describe('codePointAt', () => {
  it('returns -1 past the end instead of undefined', () => {
    expect(codePointAt('abc', 1)).toBe('b'.charCodeAt(0))
    expect(codePointAt('abc', 3)).toBe(-1)
    expect(codePointAt('', 0)).toBe(-1)
  })

  it('reads surrogate pairs as one code point', () => {
    expect(codePointAt('😀', 0)).toBe(0x1f600)
  })
})

describe('foldCase', () => {
  it('lowercases ascii without touching non-letters', () => {
    expect(foldCase(0x41)).toBe('a')
    expect(foldCase(0x5a)).toBe('z')
    expect(foldCase(0x61)).toBe('a')
    expect(foldCase(0x30)).toBe('0')
    expect(foldCase(0x2a)).toBe('*')
  })

  it('applies the CaseFolding.txt overrides', () => {
    // sharp s: U+00DF folds to "ss"
    expect(foldCase(0x00df)).toBe('ss')
    // capital sigma folds to lowercase sigma
    expect(foldCase(0x03a3)).toBe('σ')
    // U+1E9E (capital sharp s) folds to "ss" as well
    expect(foldCase(0x1e9e)).toBe('ss')
  })

  it('falls back to toLowerCase for the rest of bmp and astral', () => {
    expect(foldCase(0x00c9)).toBe('é') // É -> é
    expect(foldCase(0x0424)).toBe('ф') // Cyrillic capital EF
    expect(foldCase(0x1f600)).toBe('😀') // unchanged
  })

  it('misses on both sides of the override table', () => {
    // below the first override entry and above the last: binary search walks
    // off both ends without matching
    expect(foldCase(0x80)).toBe('\u0080') // no case mapping: returns itself
    const lastOverride = 0x1df95
    expect(foldCase(lastOverride + 1)).toBe(String.fromCodePoint(lastOverride + 1).toLowerCase())
  })
})
