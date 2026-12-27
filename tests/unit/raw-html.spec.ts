import { describe, expect, it } from 'vitest'
import { scanHtmlTag } from '../../src/inline/raw-html'

// the raw HTML grammar, §6.6: open tags, closing tags, comments (including the
// 0.31.2 WHATWG <!--> forms), PIs, declarations, CDATA, and the one-newline
// whitespace rule inside tags.

describe('scanHtmlTag open tags', () => {
  it('scans plain and attributed tags', () => {
    expect(scanHtmlTag('<a>', 0)).toBe(3)
    expect(scanHtmlTag('<a href="x y">', 0)).toBe(14)
    expect(scanHtmlTag("<a href='x'>", 0)).toBe(12)
    expect(scanHtmlTag('<a href=x>', 0)).toBe(10)
    // a quoted value may contain < and >
    expect(scanHtmlTag('<a b="<">', 0)).toBe(9)
  })

  it('scans self-closing tags', () => {
    expect(scanHtmlTag('<br/>', 0)).toBe(5)
    expect(scanHtmlTag('<a x />', 0)).toBe(7)
    // a slash not followed by > is not a self-closing tag
    expect(scanHtmlTag('<a /x>', 0)).toBe(-1)
  })

  it('attributes need separating whitespace (§6.6)', () => {
    // <a href='b'title=t> is not a tag
    expect(scanHtmlTag("<a href='b't>", 0)).toBe(-1)
  })

  it('unquoted values stop at whitespace and forbidden characters', () => {
    expect(scanHtmlTag('<a b=c d>', 0)).toBe(9)
    expect(scanHtmlTag('<a b="x"d>', 0)).toBe(-1)
  })

  it('an empty unquoted value is not a tag', () => {
    expect(scanHtmlTag('<a b=>', 0)).toBe(-1)
    expect(scanHtmlTag('<a b= >', 0)).toBe(-1)
  })

  it('attribute names may start with _ or : and continue with . - :', () => {
    expect(scanHtmlTag('<a _b=1 :c=2 d.e=3 f-g=4>', 0)).toBe(25)
    expect(scanHtmlTag('<a 1b>', 0)).toBe(-1)
  })

  it('quoted values must be closed', () => {
    expect(scanHtmlTag('<a b="x', 0)).toBe(-1)
    expect(scanHtmlTag("<a b='x>", 0)).toBe(-1)
  })

  it('allows at most one newline in each whitespace gap', () => {
    expect(scanHtmlTag('<a\nb>', 0)).toBe(5)
    expect(scanHtmlTag('<a b\n\nc>', 0)).toBe(-1)
    expect(scanHtmlTag('<a b=\n\nx>', 0)).toBe(-1)
    expect(scanHtmlTag('<a\n\nb>', 0)).toBe(-1)
  })

  it('stops at end of input instead of running away', () => {
    expect(scanHtmlTag('<a b=', 0)).toBe(-1)
    expect(scanHtmlTag('<', 0)).toBe(-1)
    expect(scanHtmlTag('<a', 0)).toBe(-1)
    // whitespace consumed to end of input: no attribute name follows
    expect(scanHtmlTag('<a ', 0)).toBe(-1)
  })
})

describe('scanHtmlTag closing tags', () => {
  it('scans a closing tag', () => {
    expect(scanHtmlTag('</a>', 0)).toBe(4)
    expect(scanHtmlTag('</a  \n>', 0)).toBe(7)
  })

  it('a closing tag needs a letter name and a single gap', () => {
    expect(scanHtmlTag('</1>', 0)).toBe(-1)
    expect(scanHtmlTag('</', 0)).toBe(-1)
    expect(scanHtmlTag('</a b>', 0)).toBe(-1)
  })
})

describe('scanHtmlTag special forms', () => {
  it('comments: classic, <!-->, <!--->, unclosed', () => {
    expect(scanHtmlTag('<!-- x -->', 0)).toBe(10)
    expect(scanHtmlTag('<!-->', 0)).toBe(5)
    expect(scanHtmlTag('<!--->', 0)).toBe(6)
    expect(scanHtmlTag('<!-- x', 0)).toBe(-1)
  })

  it('CDATA sections', () => {
    expect(scanHtmlTag('<![CDATA[x]]>', 0)).toBe(13)
    expect(scanHtmlTag('<![CDATA[x', 0)).toBe(-1)
  })

  it('declarations need a letter after <!', () => {
    expect(scanHtmlTag('<!DOCTYPE html>', 0)).toBe(15)
    expect(scanHtmlTag('<!->', 0)).toBe(-1)
    expect(scanHtmlTag('<!', 0)).toBe(-1)
    // a declaration that never closes
    expect(scanHtmlTag('<!A', 0)).toBe(-1)
  })

  it('processing instructions end at ?>', () => {
    expect(scanHtmlTag('<?php ?>', 0)).toBe(8)
    expect(scanHtmlTag('<?x', 0)).toBe(-1)
  })

  it('anything else after < is not a tag', () => {
    expect(scanHtmlTag('<1a>', 0)).toBe(-1)
    expect(scanHtmlTag('x<a>', 0)).toBe(-1)
  })
})
