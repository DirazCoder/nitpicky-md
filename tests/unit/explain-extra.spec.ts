import { describe, expect, it } from 'vitest'
import { explain, formatExplanation, parse } from '../../src/api'
import { explainAt, resolvePosition } from '../../src/explain'
import type { TraceEvent } from '../../src/trace'

// explain() plumbing: position resolution, the deepest-node walk, trace
// filtering/sorting, summary building and the formatted output.

describe('resolvePosition', () => {
  it('resolves line/column within the document', () => {
    expect(resolvePosition('ab\ncd', { line: 2, column: 2 })).toBe(4)
    expect(resolvePosition('ab\ncd', 3)).toBe(3)
  })

  it('a line past the end keeps counting empty line lengths', () => {
    // resolvePosition does not clamp: line 9 walks 8 line-starts forward
    expect(resolvePosition('ab\ncd', { line: 9, column: 1 })).toBe(12)
  })

  it('a column past the line end clamps to the line length', () => {
    expect(resolvePosition('ab\ncd', { line: 1, column: 99 })).toBe(2)
  })

  it('counts columns in code points across astral characters', () => {
    expect(resolvePosition('😀x', { line: 1, column: 2 })).toBe(2)
    expect(resolvePosition('😀x', { line: 1, column: 3 })).toBe(3)
  })
})

describe('explainAt', () => {
  const doc = parse('hello')

  it('describes a bare text node passed as the root', () => {
    const para = parse('x').children[0]
    const textNode = para?.type === 'paragraph' ? para.children[0] : undefined
    const out = explainAt(textNode as never, [], 0, { offset: 0, line: 1, column: 1 })
    expect(out.summary).toContain('plain text inside a document')
  })

  it('ignores trace events without a start', () => {
    const ev: TraceEvent = { construct: 'link', phase: 'inline', verdict: 'rejected' }
    const out = explainAt(doc, [ev], 0, { offset: 0, line: 1, column: 1 })
    expect(out.accepted).toEqual([])
    expect(out.rejected).toEqual([])
  })

  it('sorts rejected inline attempts ahead of block noise by distance', () => {
    const events: TraceEvent[] = [
      {
        construct: 'atx-heading',
        phase: 'block',
        verdict: 'rejected',
        start: 0,
        reason: 'no-heading-marker',
      },
      { construct: 'link', phase: 'inline', verdict: 'rejected', start: 1, reason: 'no-opener' },
      {
        construct: 'emphasis',
        phase: 'inline',
        verdict: 'rejected',
        start: 3,
        reason: 'no-opener',
      },
    ]
    const out = explainAt(doc, events, 2, { offset: 2, line: 1, column: 3 })
    expect(out.rejected[0]?.construct).toBe('link')
    // inline rejections first, then block ones by distance
    expect(out.rejected.map((e) => e.construct)).toEqual(['link', 'emphasis', 'atx-heading'])
  })

  it('sorts pure block rejections by distance', () => {
    const events: TraceEvent[] = [
      { construct: 'fenced-code', phase: 'block', verdict: 'rejected', start: 3 },
      { construct: 'atx-heading', phase: 'block', verdict: 'rejected', start: 0 },
    ]
    const out = explainAt(parse('ab\ncd\nef'), events, 0, { offset: 0, line: 1, column: 1 })
    expect(out.rejected.map((e) => e.construct)).toEqual(['atx-heading', 'fenced-code'])
  })

  it('builds summaries for text, escapes and entities', () => {
    const esc = explain('\\*', 1)
    expect(esc.summary).toContain('escaped character')
    const ent = explain('&amp;', 0)
    expect(ent.summary).toContain('character reference')
  })

  it('describes text inside non-paragraph parents', () => {
    const out = explain('| h |\n| - |\n| x |', { line: 3, column: 3 }, { dialect: 'gfm' })
    expect(out.summary).toContain('plain text inside a table-cell')
  })

  it('handles a position no child covers and traces with no reasons', () => {
    // offset 1 is the newline gap between two paragraphs: only the document holds it
    const gap = explain('a\n\nb', 1)
    expect(gap.path.map((n) => n.type)).toEqual(['document'])
    // no rejections at all: the summary has no "not <construct>" tail
    const plain = explainAt(parse('x'), [], 0, { offset: 0, line: 1, column: 1 })
    expect(plain.summary).not.toContain('not ')
  })

  it('formats a document-only explanation without a path line', () => {
    // the gap position's path is just the document, so the formatted output
    // skips the path line but still names the rule and its spec section
    const gap = explain('a\n\nb', 1)
    const text = formatExplanation(gap)
    expect(text).toContain('1:2 (offset 1)')
    expect(text).not.toContain('path:')
    expect(text).toContain('rule: document (§3,')
  })
})

describe('formatExplanation', () => {
  it('renders path, rule and rejected attempts', () => {
    const out = explain('*em*', 0, { dialect: 'gfm', trace: true })
    const text = formatExplanation(out)
    expect(text).toContain('1:1 (offset 0)')
    expect(text).toContain('path: document > paragraph > emphasis')
    expect(text).toContain('rule: emphasis')
    // a fabricated trace controls the rejected list deterministically
    const doc = parse('a')
    const ev: TraceEvent = {
      construct: 'link',
      phase: 'inline',
      verdict: 'rejected',
      start: 0,
      reason: 'no-destination-or-title',
    }
    const fabricated = explainAt(doc, [ev], 0, { offset: 0, line: 1, column: 1 })
    expect(formatExplanation(fabricated)).toContain('tried link: rejected')
  })

  it('quotes custom reasons verbatim when no phrase exists', () => {
    const doc = parse('x')
    const ev: TraceEvent = {
      construct: 'mystery',
      phase: 'block',
      verdict: 'rejected',
      start: 0,
      reason: 'custom-reason',
      spec: 'Example Spec 1.1',
    }
    const out = explainAt(doc, [ev], 0, { offset: 0, line: 1, column: 1 })
    const text = formatExplanation(out)
    expect(text).toContain('tried mystery: rejected -- custom-reason (Example Spec 1.1)')
  })
})
