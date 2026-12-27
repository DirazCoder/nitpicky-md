import { describe, expect, it } from 'vitest'
import {
  normalizeLabel,
  scanLinkDestination,
  scanLinkLabel,
  scanLinkTitle,
} from '../../src/inline/links'

// link destination / title / label scanning (§6.3) and label normalization
// (§4.14). these run on every bracket close, so the corner grammar cases
// (escapes, balanced parens, entity decoding, label limits) get pinned here.

describe('scanLinkDestination', () => {
  it('scans a bare destination and stops at whitespace or an unmatched )', () => {
    expect(scanLinkDestination('/url', 0)).toEqual({ value: '/url', end: 4, raw: '/url' })
    const paren = scanLinkDestination('(a(b))', 0)
    expect(paren?.value).toBe('(a(b))')
    const stop = scanLinkDestination('/url)tail', 0)
    expect(stop?.value).toBe('/url')
  })

  it('an empty bare destination is invalid; an empty <> one is fine', () => {
    expect(scanLinkDestination('', 0)).toBeNull()
    expect(scanLinkDestination('<>', 0)).toEqual({ value: '', end: 2, raw: '<>' })
  })

  it('pointy destinations reject newlines, <, and missing >', () => {
    expect(scanLinkDestination('<a\nb>', 0)).toBeNull()
    expect(scanLinkDestination('<a<b>', 0)).toBeNull()
    expect(scanLinkDestination('<ab', 0)).toBeNull()
  })

  it('unescapes backslash escapes and entities in both forms', () => {
    expect(scanLinkDestination('<a\\*b>', 0)?.value).toBe('a*b')
    expect(scanLinkDestination('a%20b', 0)?.value).toBe('a%20b')
    expect(scanLinkDestination('<a&amp;b>', 0)?.value).toBe('a&b')
    expect(scanLinkDestination('a\\(b', 0)?.value).toBe('a(b')
    // an ampersand that isn't an entity stays literal
    expect(scanLinkDestination('a&nope;b', 0)?.value).toBe('a&nope;b')
  })

  it('stops at ascii control characters in bare destinations', () => {
    // control chars and spaces end a bare dest; nbsp does NOT (example 507)
    const ctrl = scanLinkDestination('a\u0001b', 0)
    expect(ctrl?.value).toBe('a')
    const sp = scanLinkDestination('a b', 0)
    expect(sp?.value).toBe('a')
    const nbsp = scanLinkDestination('a\u00a0b', 0)
    expect(nbsp?.value).toBe('a\u00a0b')
  })

  it('a bare destination ending in a lone backslash keeps the backslash', () => {
    // the escape guard needs a char after the backslash; at end-of-string
    // the backslash is literal content
    expect(scanLinkDestination('/url\\', 0)?.value).toBe('/url\\')
  })
})

describe('scanLinkTitle', () => {
  it('scans quoted titles and decodes escapes', () => {
    expect(scanLinkTitle('"hi"', 0)).toEqual({ value: 'hi', end: 4, raw: '"hi"' })
    expect(scanLinkTitle("'x\\'y'", 0)?.value).toBe("x'y")
    expect(scanLinkTitle('(t)', 0)?.value).toBe('t')
  })

  it('returns null for other openers and unterminated titles', () => {
    expect(scanLinkTitle('x', 0)).toBeNull()
    expect(scanLinkTitle('"x', 0)).toBeNull()
  })
})

describe('scanLinkLabel', () => {
  it('scans a label and rejects nesting', () => {
    expect(scanLinkLabel('[foo]', 0)).toEqual({ raw: 'foo', end: 5 })
    expect(scanLinkLabel('[a[b]', 0)).toBeNull()
  })

  it('rejects empty and over-long labels', () => {
    expect(scanLinkLabel('[]', 0)).toBeNull()
    expect(scanLinkLabel('[' + 'x'.repeat(1000) + ']', 0)).toBeNull()
    // 999 chars is the limit
    expect(scanLinkLabel('[' + 'x'.repeat(999) + ']', 0)).not.toBeNull()
  })

  it('a backslash hides the next character from label scanning', () => {
    expect(scanLinkLabel('[a\\]b]', 0)?.raw).toBe('a\\]b')
  })

  it('returns null when it does not start at a bracket', () => {
    expect(scanLinkLabel('foo', 0)).toBeNull()
  })

  it('an unterminated label is null', () => {
    expect(scanLinkLabel('[foo', 0)).toBeNull()
  })
})

describe('normalizeLabel', () => {
  it('trims, collapses whitespace and case-folds', () => {
    expect(normalizeLabel('  Foo \n Bar  ')).toBe('foo bar')
    expect(normalizeLabel('ẞ')).toBe('ss') // sharp s folds fully
  })

  it('folds astral characters by code point', () => {
    expect(normalizeLabel('😀A')).toBe('😀a')
    expect(normalizeLabel('A😀 B')).toBe('a😀 b')
  })

  it('whitespace-only labels normalize to the empty string', () => {
    expect(normalizeLabel(' \t ')).toBe('')
    expect(normalizeLabel('')).toBe('')
  })
})
