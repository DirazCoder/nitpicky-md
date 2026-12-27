import { describe, expect, it } from 'vitest'
import { parse, childNodes } from '../../src/api'
import type { MdNode } from '../../src/ast'

// inline-phase constructs the spec examples don't reach: gfm tilde runs,
// empty reference labels, and broken inline link tails.

/** inline children of the first block (a paragraph in every case below) */
const inlineOf = (md: string, options?: { dialect: 'commonmark' | 'gfm' }): readonly MdNode[] => {
  const doc = parse(md, options)
  const first = doc.children[0]
  return first ? childNodes(first) : []
}

describe('gfm strikethrough edge cases', () => {
  it('tilde runs longer than two are literal text', () => {
    const kids = inlineOf('a ~~~b~~~ c', { dialect: 'gfm' })
    expect(kids.map((c) => c.type)).toEqual(['text'])
    expect(kids[0]).toMatchObject({ value: 'a ~~~b~~~ c' })
  })

  it('strikethrough only pairs equal-length tilde runs', () => {
    // the single ~ closer cannot pair with the ~~ opener; the trailing ~~ pair
    const kids = inlineOf('~~x ~y~~ z', { dialect: 'gfm' })
    expect(kids.map((c) => c.type)).toContain('strikethrough')
  })

  it('commonmark treats tildes as plain text', () => {
    expect(inlineOf('a ~~b~~ c').map((c) => c.type)).toEqual(['text'])
  })
})

describe('reference link labels', () => {
  it('a whitespace-only full label is empty, not undefined', () => {
    expect(inlineOf('[a][ ]\n\n[b]: /url').every((c) => c.type === 'text')).toBe(true)
  })

  it('a whitespace-only shortcut label also stays text', () => {
    expect(
      inlineOf('x [ ] y\n\n[ ]: /url').every((c) => c.type === 'text' || c.type === 'soft-break'),
    ).toBe(true)
  })

  it('a whitespace-only collapsed label also stays text', () => {
    expect(inlineOf('[ ][]').every((c) => c.type === 'text')).toBe(true)
  })

  it('broken inline link tails do not make links', () => {
    // unterminated pointy destination
    expect(inlineOf('[a](<x').every((c) => c.type === 'text')).toBe(true)
    // unterminated title
    expect(inlineOf('[a](/url "t').every((c) => c.type === 'text')).toBe(true)
    // a control character is not a destination and the tail fails
    expect(inlineOf('[a](\u0001)').every((c) => c.type === 'text')).toBe(true)
    // but a punctuation character is a fine bare destination
    expect(inlineOf('[a](&)')[0]?.type).toBe('link')
  })
})
