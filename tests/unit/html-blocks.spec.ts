import { describe, expect, it } from 'vitest'
import { htmlBlockEnd, htmlBlockStart } from '../../src/block/html-blocks'

// the seven html block start conditions (§4.6) as a table: each type, the
// interrupt rule for type 7, and the end conditions for types 1-5.

describe('htmlBlockStart', () => {
  it('types 1-6 by their start conditions', () => {
    expect(htmlBlockStart('<pre>', 0, false)).toBe(1)
    expect(htmlBlockStart('<SCRIPT x>', 0, false)).toBe(1)
    expect(htmlBlockStart('<!-- c -->', 0, false)).toBe(2)
    expect(htmlBlockStart('<?php ?>', 0, false)).toBe(3)
    expect(htmlBlockStart('<!DOCTYPE html>', 0, false)).toBe(4)
    expect(htmlBlockStart('<![CDATA[x]]>', 0, false)).toBe(5)
    expect(htmlBlockStart('<table>', 0, false)).toBe(6)
    expect(htmlBlockStart('</table>', 0, false)).toBe(6)
  })

  it('type 7: a complete tag alone on the line', () => {
    expect(htmlBlockStart('<span>', 0, false)).toBe(7)
    expect(htmlBlockStart('<span x=1 >  ', 0, false)).toBe(7)
    expect(htmlBlockStart('</span>', 0, false)).toBe(7)
    expect(htmlBlockStart('<span/>', 0, false)).toBe(7)
  })

  it('type 7 cannot interrupt a paragraph', () => {
    expect(htmlBlockStart('<span>', 0, true)).toBeNull()
    // but types 1-6 can
    expect(htmlBlockStart('<pre>', 0, true)).toBe(1)
  })

  it('type 1 carve-out: a self-closing <pre/> is NOT type 1 or 7', () => {
    // the lookahead needs [ \t>]|$, so '<pre/>' misses type 1; and the
    // type-7 check carves pre/script/style/textarea out -- nothing matches
    expect(htmlBlockStart('<pre/>', 0, false)).toBeNull()
    expect(htmlBlockStart('<SCRIPT/>', 0, false)).toBeNull()
  })

  it('incomplete tags and trailing junk are not type 7', () => {
    expect(htmlBlockStart('<span', 0, false)).toBeNull()
    expect(htmlBlockStart('<span> tail', 0, false)).toBeNull()
    expect(htmlBlockStart('plain', 0, false)).toBeNull()
    expect(htmlBlockStart('', 0, false)).toBeNull()
  })

  it('respects the nonspace offset', () => {
    expect(htmlBlockStart('   <div>', 3, false)).toBe(6)
  })
})

describe('htmlBlockEnd', () => {
  it('type 1 ends at the closing tag', () => {
    expect(htmlBlockEnd(1, '<pre>x</pre>')).toBe(true)
    expect(htmlBlockEnd(1, '<pre>x')).toBe(false)
  })

  it('types 2-5 end at their terminators', () => {
    expect(htmlBlockEnd(2, '<!-- x -->')).toBe(true)
    expect(htmlBlockEnd(2, '<!-- x')).toBe(false)
    expect(htmlBlockEnd(3, '<?x?>')).toBe(true)
    expect(htmlBlockEnd(3, '<?x')).toBe(false)
    expect(htmlBlockEnd(4, '<!A x>')).toBe(true)
    expect(htmlBlockEnd(4, '<!A x')).toBe(false)
    expect(htmlBlockEnd(5, '<![CDATA[x]]>')).toBe(true)
    expect(htmlBlockEnd(5, '<![CDATA[x')).toBe(false)
  })

  it('types 6 and 7 end on blank lines, never in content', () => {
    expect(htmlBlockEnd(6, '<div>')).toBe(false)
    expect(htmlBlockEnd(7, '<span> x')).toBe(false)
  })
})
