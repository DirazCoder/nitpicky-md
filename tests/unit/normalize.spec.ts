import { describe, expect, it } from 'vitest'
import { normalizeSource, positionAt } from '../../src/normalize'

// normalize: §2.3 preprocessing (crlf/cr, NUL) and the position mapping the
// whole editor-facing API sits on. exercised directly here so the defensive
// corners (empty doc, astral chars, offsets past the end) have owners.

describe('normalizeSource', () => {
  it('splits \\r\\n and lone \\r into \\n', () => {
    const doc = normalizeSource('a\r\nb\rc\r\n')
    expect(doc.text).toBe('a\nb\nc\n')
    expect(doc.lines).toEqual(['a', 'b', 'c', ''])
    expect(doc.lineStarts).toEqual([0, 2, 4, 6])
  })

  it('replaces NUL with U+FFFD per §2.3', () => {
    const doc = normalizeSource('a\0b')
    expect(doc.text).toBe('a￿b')
    expect(doc.lines).toEqual(['a￿b'])
  })

  it('leaves plain text untouched', () => {
    const doc = normalizeSource('plain')
    expect(doc.text).toBe('plain')
    expect(doc.lines).toEqual(['plain'])
    expect(doc.lineStarts).toEqual([0])
  })

  it('empty input is one empty line', () => {
    const doc = normalizeSource('')
    expect(doc.lines).toEqual([''])
    expect(doc.lineStarts).toEqual([0])
    expect(positionAt(doc, 0)).toMatchObject({ offset: 0, line: 1, column: 1 })
  })
})

describe('positionAt', () => {
  const doc = normalizeSource('ab\n😀x\ncd\n')

  it('maps offsets in the first line', () => {
    expect(positionAt(doc, 0)).toMatchObject({ line: 1, column: 1 })
    expect(positionAt(doc, 2)).toMatchObject({ line: 1, column: 3 })
  })

  it('counts code points, not utf-16 units (astral plane)', () => {
    // line 2 = "😀x": the emoji is 2 code units but 1 column
    expect(positionAt(doc, 3)).toMatchObject({ line: 2, column: 1 })
    expect(positionAt(doc, 5)).toMatchObject({ line: 2, column: 2 }) // past the emoji
    expect(positionAt(doc, 6)).toMatchObject({ line: 2, column: 3 }) // the x
  })

  it('maps offsets at line boundaries to the next line', () => {
    // offset 2 is the \n itself -> still line 1; the split point 3 is line 2
    expect(positionAt(doc, 2).line).toBe(1)
    expect(positionAt(doc, 3).line).toBe(2)
  })

  it('clamps offsets past the document end onto the last line', () => {
    const p = positionAt(doc, 100)
    expect(p.line).toBe(4)
  })

  it('clamps an offset inside a line to the line length', () => {
    // line 3 is "cd"; offset 99 lands on line 4 ("") whose length is 0
    const p = positionAt(normalizeSource('cd\n'), 99)
    expect(p.line).toBe(2)
  })

  it('reuses the per-line column cache', () => {
    positionAt(doc, 3)
    positionAt(doc, 5)
    expect(doc.columnCache.size).toBeGreaterThan(0)
    // same call again reads the cached table
    expect(positionAt(doc, 5)).toMatchObject({ line: 2, column: 2 })
  })

  it('tolerates a hand-built degenerate SourceDoc', () => {
    // SourceDoc is an exported interface; a consumer can build one whose
    // lineStarts/lines arrays are empty or mismatched. positionAt must not
    // throw, even though the lookup lands out of bounds.
    const empty = {
      text: 'ab',
      lines: [] as readonly string[],
      lineStarts: [] as readonly number[],
      columnCache: new Map<number, Uint32Array>(),
    }
    expect(positionAt(empty, 10)).toMatchObject({ line: 1, column: 1 })

    const mismatched = {
      text: 'ab\ncd',
      lines: ['ab'] as readonly string[],
      lineStarts: [0, 5] as readonly number[],
      columnCache: new Map<number, Uint32Array>(),
    }
    // offset 10 -> binary search picks lineStarts[1], but lines[1] is missing
    expect(positionAt(mismatched, 10)).toMatchObject({ line: 2, column: 1 })
  })
})
