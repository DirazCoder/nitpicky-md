import { describe, expect, it } from 'vitest'
import {
  scanAtxHeading,
  scanFence,
  scanListMarker,
  scanSetextUnderline,
  scanThematicBreak,
} from '../../src/block/starts'
import type { NearMiss } from '../../src/trace'

// the block start scanners. these get enormous exercise through the spec
// suites; the direct tests here pin the corners the spec examples don't.

const noNearMiss = (): ((nm: NearMiss) => void) => () => {}

describe('scanAtxHeading', () => {
  it('reads depth, content offset and content end', () => {
    expect(scanAtxHeading('### hi ###', 0)).toEqual({
      depth: 3,
      contentOffset: 4,
      contentEnd: 6,
    })
  })

  it('requires a space or eol after the hashes', () => {
    expect(scanAtxHeading('#hi', 0)).toBeNull()
    expect(scanAtxHeading('#\thi', 0)).not.toBeNull()
    expect(scanAtxHeading('#', 0)).toEqual({ depth: 1, contentOffset: 1, contentEnd: 1 })
  })

  it('rejects runs of 7+ hashes', () => {
    expect(scanAtxHeading('####### x', 0)).toBeNull()
  })

  it('a closing sequence must be the whole content or follow whitespace', () => {
    // "## x #" -- the trailing # run follows a space: stripped
    const m = scanAtxHeading('## x #', 0)
    expect(m?.contentEnd).toBe(4)
    // "## x#y#" -- the trailing # run follows 'y': it is content, kept
    const m2 = scanAtxHeading('## x#y#', 0)
    expect(m2?.contentEnd).toBe(7)
    // "## foo #bar" -- the line ends in "bar", nothing to strip
    const m3 = scanAtxHeading('## foo #bar', 0)
    expect(m3?.contentEnd).toBe(11)
    // whole-content closing sequence: content is empty at the end of the #s
    expect(scanAtxHeading('###', 0)?.contentEnd).toBe(3)
  })

  it('strips trailing whitespace around content and closing sequence', () => {
    // trailing spaces after the content are not content
    expect(scanAtxHeading('# hi  ', 0)?.contentEnd).toBe(4)
    // trailing spaces after a closing sequence
    expect(scanAtxHeading('## x #  ', 0)?.contentEnd).toBe(4)
  })

  it('works from a nonzero nonspace offset', () => {
    expect(scanAtxHeading('  > ## x', 4)?.depth).toBe(2)
  })

  it('hashes glued to text after 6 still fail', () => {
    expect(scanAtxHeading('######x', 0)).toBeNull()
    expect(scanAtxHeading('###### x', 0)?.depth).toBe(6)
  })
})

describe('scanSetextUnderline', () => {
  it('recognizes = and - underlines with trailing whitespace', () => {
    expect(scanSetextUnderline('===', 0)).toBe(1)
    expect(scanSetextUnderline('---  \t', 0)).toBe(2)
  })

  it('rejects other characters and trailing junk', () => {
    expect(scanSetextUnderline('***', 0)).toBeNull()
    expect(scanSetextUnderline('== x', 0)).toBeNull()
    expect(scanSetextUnderline('', 0)).toBeNull()
  })
})

describe('scanThematicBreak', () => {
  it('accepts three or more of one char, with spaces', () => {
    expect(scanThematicBreak('***', 0)).toBe(true)
    expect(scanThematicBreak('- - -', 0)).toBe(true)
    expect(scanThematicBreak('___', 0)).toBe(true)
    expect(scanThematicBreak('  ***  ', 2)).toBe(true)
  })

  it('rejects short runs, mixed chars and other starts', () => {
    expect(scanThematicBreak('**', 0)).toBe(false)
    expect(scanThematicBreak('*-_', 0)).toBe(false)
    // a non-/-_/* start returns the falsy null cast (callers only truthy-test)
    expect(scanThematicBreak('a**', 0)).toBe(null as unknown as boolean)
    expect(scanThematicBreak('', 0)).toBe(null as unknown as boolean)
  })
})

describe('scanFence', () => {
  it('reads backtick and tilde fences with info strings', () => {
    expect(scanFence('```js', 0, 0)).toEqual({
      char: '`',
      length: 3,
      column: 0,
      info: 'js',
    })
    expect(scanFence('~~~', 0, 2)).toEqual({ char: '~', length: 3, column: 2, info: '' })
  })

  it('rejects short runs and backticks in backtick info strings', () => {
    expect(scanFence('``x', 0, 0)).toBeNull()
    expect(scanFence('``` a`b', 0, 0)).toBeNull()
    // tilde fences may contain backticks in the info string; the leading
    // space stays in the raw info (trimmed at finalize)
    expect(scanFence('~~~ a`b', 0, 0)?.info).toBe(' a`b')
  })

  it('a non-fence character is not a fence', () => {
    expect(scanFence('x~~', 0, 0)).toBeNull()
  })
})

describe('scanListMarker', () => {
  it('reads bullets and ordered markers', () => {
    expect(scanListMarker('- x', 0, 0, false, noNearMiss())).toMatchObject({
      ordered: false,
      bullet: '-',
      blankAfter: false,
    })
    expect(scanListMarker('* x', 0, 0, false, noNearMiss())).toMatchObject({ bullet: '*' })
    expect(scanListMarker('+ x', 0, 0, false, noNearMiss())).toMatchObject({ bullet: '+' })
    expect(scanListMarker('10) x', 0, 0, false, noNearMiss())).toMatchObject({
      ordered: true,
      start: 10,
      delimiter: ')',
    })
  })

  it('marker with no following space is not a list', () => {
    expect(scanListMarker('*foo', 0, 0, false, noNearMiss())).toBeNull()
    expect(scanListMarker('1.x', 0, 0, false, noNearMiss())).toBeNull()
  })

  it('empty marker line puts content one past the marker (example 328)', () => {
    const m = scanListMarker('-', 0, 0, false, noNearMiss())
    expect(m).toMatchObject({ blankAfter: true, contentCol: 2 })
  })

  it('five or more spaces of padding also put content one past the marker', () => {
    const m = scanListMarker('-     x', 0, 0, false, noNearMiss())
    expect(m?.contentCol).toBe(2)
    // exactly 4 spaces: content sits after the padding
    const m2 = scanListMarker('-    x', 0, 0, false, noNearMiss())
    expect(m2?.contentCol).toBe(5)
  })

  it('tabs count as up-to-4 columns of space', () => {
    const m = scanListMarker('-\tx', 0, 0, false, noNearMiss())
    expect(m).not.toBeNull()
    expect(m?.contentCol).toBe(4)
  })

  it('empty items cannot interrupt a paragraph', () => {
    expect(scanListMarker('-', 0, 0, true, noNearMiss())).toBeNull()
  })

  it('ordered lists not starting at 1 interrupt only with a near miss', () => {
    const misses: NearMiss[] = []
    const m = scanListMarker('2. x', 0, 0, true, (nm) => misses.push(nm))
    expect(m).toBeNull()
    expect(misses).toEqual([{ code: 'list-interrupt-needs-start-1', offset: 0 }])
    // start 1 interrupts cleanly
    expect(scanListMarker('1. x', 0, 0, true, noNearMiss())).not.toBeNull()
  })

  it('rejects 10+ digit numbers and missing delimiters', () => {
    expect(scanListMarker('1234567890. x', 0, 0, false, noNearMiss())).toBeNull()
    expect(scanListMarker('123456789. x', 0, 0, false, noNearMiss())).not.toBeNull()
    expect(scanListMarker('123 x', 0, 0, false, noNearMiss())).toBeNull()
    // digits run to end of line with no delimiter at all
    expect(scanListMarker('123', 0, 0, false, noNearMiss())).toBeNull()
  })

  it('returns null for anything else, including an out-of-range ns', () => {
    expect(scanListMarker('plain', 0, 0, false, noNearMiss())).toBeNull()
    expect(scanListMarker('', 3, 0, false, noNearMiss())).toBeNull()
  })
})
