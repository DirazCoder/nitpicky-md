import { describe, expect, it } from 'vitest'
import { distillDiagnostics } from '../../src/diagnostics'
import type { NearMiss } from '../../src/trace'

// distillDiagnostics owns the near-miss -> diagnostic mapping. the parser
// feeds it through analyze(), but the table's every branch (missing rules,
// dedupe, fixless entries, fabricated offsets) is simpler to pin directly.

describe('distillDiagnostics', () => {
  it('drops near misses whose code has no rule', () => {
    // list-nesting-under-indent and html-block-in-paragraph are recorded by
    // the parser but deliberately not surfaced (see README)
    const out = distillDiagnostics([{ code: 'list-nesting-under-indent', offset: 0 }], 'x')
    expect(out).toEqual([])
    const out2 = distillDiagnostics([{ code: 'html-block-in-paragraph', offset: 0 }], 'x')
    expect(out2).toEqual([])
  })

  it('dedupes the same code at the same offset', () => {
    const nm: NearMiss = { code: 'emphasis-unclosed', offset: 0, detail: '*' }
    const out = distillDiagnostics([nm, { ...nm }], '**x')
    expect(out).toHaveLength(1)
  })

  it('keeps the same code at different offsets', () => {
    const out = distillDiagnostics(
      [
        { code: 'emphasis-unclosed', offset: 0, detail: '*' },
        { code: 'emphasis-unclosed', offset: 4, detail: '*' },
      ],
      'a * b * c',
    )
    expect(out).toHaveLength(2)
  })

  it('sorts diagnostics by source offset', () => {
    const out = distillDiagnostics(
      [
        { code: 'emphasis-unclosed', offset: 6, detail: '*' },
        { code: 'emphasis-unclosed', offset: 0, detail: '*' },
      ],
      'a * b * c * d',
    )
    expect(out.map((d) => d.span.start.offset)).toEqual([0, 6])
  })

  it('emits a fix for atx-missing-space', () => {
    const out = distillDiagnostics([{ code: 'atx-missing-space', offset: 0 }], '#a\n#b')
    expect(out[0]?.fix).toEqual({ start: 1, end: 1, replacement: ' ' })
    expect(out[0]?.span).toMatchObject({
      start: { line: 1, column: 1 },
      end: { line: 1, column: 2 },
    })
  })

  it('drops a fix whose start would be negative (fabricated offset)', () => {
    // offset -2 -> fix.start = -1: defensive contract of the fix builder
    const out = distillDiagnostics([{ code: 'atx-missing-space', offset: -2 }], '#a')
    expect(out[0]?.code).toBe('atx-missing-space')
    expect(out[0]?.fix).toBeUndefined()
  })

  it('fence-unclosed fix appends the closing fence at document end', () => {
    const out = distillDiagnostics(
      [{ code: 'fence-unclosed', offset: 0, detail: '````' }],
      '````\ncode',
    )
    expect(out[0]?.fix).toEqual({ start: 9, end: 9, replacement: '\n````' })
    expect(out[0]?.message).toBe('fenced code block never closes')
  })

  it('fence-unclosed without detail defaults the fence string', () => {
    const out = distillDiagnostics([{ code: 'fence-unclosed', offset: 0 }], '```')
    expect(out[0]?.fix?.replacement).toBe('\n```')
  })

  it('emphasis-unclosed falls back to * in its message without detail', () => {
    const out = distillDiagnostics([{ code: 'emphasis-unclosed', offset: 0 }], 'a')
    expect(out[0]?.message).toBe('unmatched * delimiter: emphasis opened but never closed')
  })

  it('table-cell-count-mismatch without detail falls back in its message', () => {
    const out = distillDiagnostics([{ code: 'table-cell-count-mismatch', offset: 0 }], 'a')
    expect(out[0]?.message).toBe("delimiter row doesn't match the header row (cell counts differ)")
  })

  it('span lengths: fence-unclosed covers 3, others are points', () => {
    const fence = distillDiagnostics([{ code: 'fence-unclosed', offset: 0 }], '``` x')
    expect(fence[0]?.span.end.column).toBe(4)
    const atx = distillDiagnostics([{ code: 'atx-missing-space', offset: 0 }], '#x')
    expect(atx[0]?.span.end.column).toBe(2)
    const raw = distillDiagnostics([{ code: 'raw-html-malformed', offset: 0 }], '<a')
    expect(raw[0]?.span.end.column).toBe(2)
  })

  it('covers every severity class', () => {
    const out = distillDiagnostics(
      [
        { code: 'link-inline-malformed', offset: 0 },
        { code: 'emphasis-unclosed', offset: 1, detail: '*' },
        { code: 'list-interrupt-needs-start-1', offset: 2 },
      ],
      'a b c',
    )
    expect(out.map((d) => d.severity)).toEqual(['error', 'warn', 'info'])
  })
})
