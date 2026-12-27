import { describe, expect, it } from 'vitest'
import { RULE_SPECS, describeEvent, reasonNote } from '../../src/provenance'
import type { TraceEvent } from '../../src/trace'
import type { RuleId } from '../../src/ast'

// provenance: rule -> spec section mapping and the human phrases that turn a
// trace event into a sentence. every rejection reason the parsers emit must
// have a phrase here, or explain() output degrades.

describe('reasonNote', () => {
  it('returns undefined without a reason', () => {
    expect(reasonNote(undefined)).toBeUndefined()
  })

  it('maps known reasons to human phrases', () => {
    expect(reasonNote('no-opener')).toBe('no matching opening delimiter found')
    expect(reasonNote('no-heading-marker')).toBe('no # characters start the line')
    expect(reasonNote('reference-undefined')).toBe('no definition exists for that label')
  })

  it('passes unknown reasons through unchanged', () => {
    expect(reasonNote('some-future-reason')).toBe('some-future-reason')
  })
})

describe('describeEvent', () => {
  const ev = (partial: Partial<TraceEvent>): TraceEvent => ({
    construct: 'atx-heading',
    phase: 'block',
    verdict: 'rejected',
    ...partial,
  })

  it('rejected with a known reason gets the phrase', () => {
    expect(describeEvent(ev({ reason: 'no-heading-marker' }))).toBe(
      'atx-heading rejected: no # characters start the line',
    )
  })

  it('rejected with an unknown reason keeps the raw reason', () => {
    expect(describeEvent(ev({ reason: 'brand-new' }))).toBe('atx-heading rejected: brand-new')
  })

  it('rejected without a reason has no tail', () => {
    expect(describeEvent(ev({}))).toBe('atx-heading rejected')
  })

  it('accepted with a reason appends the note', () => {
    expect(describeEvent(ev({ verdict: 'accepted', reason: 'no-opener' }))).toBe(
      'atx-heading accepted (no matching opening delimiter found)',
    )
  })

  it('accepted without a reason is bare', () => {
    expect(describeEvent(ev({ verdict: 'accepted' }))).toBe('atx-heading accepted')
  })
})

describe('RULE_SPECS', () => {
  it('covers every RuleId the AST can carry', () => {
    const ruleIds: RuleId[] = [
      'document',
      'paragraph',
      'atx-heading',
      'setext-heading',
      'thematic-break',
      'indented-code',
      'fenced-code',
      'html-block',
      'blockquote',
      'list',
      'list-item',
      'link-reference-definition',
      'table',
      'table-row',
      'table-cell',
      'text',
      'escape',
      'entity',
      'code-span',
      'emphasis',
      'strong',
      'strikethrough',
      'link',
      'image',
      'autolink',
      'raw-html',
      'soft-break',
      'hard-break',
    ]
    for (const id of ruleIds) {
      expect(RULE_SPECS[id], `missing spec for ${id}`).toBeDefined()
      expect(RULE_SPECS[id]?.section.length).toBeGreaterThan(0)
      expect(RULE_SPECS[id]?.url.startsWith('https://')).toBe(true)
    }
  })

  it('cites commonmark 0.31.2 for core rules and gfm for extensions', () => {
    expect(RULE_SPECS['atx-heading']?.url).toContain('spec.commonmark.org/0.31.2')
    expect(RULE_SPECS['strikethrough']?.url).toContain('github.github.com/gfm')
    expect(RULE_SPECS['soft-break']?.section).toBe('§6.8')
  })
})
