import { describe, expect, it, vi } from 'vitest'
import { commonmarkProfile, gfmProfile, type Engine } from '../../src/api'
import { normalizeHtml, setBaselineName } from '../../src/compare'
import { compare } from '../../src/api'

// the compare pipeline: the html lexer/normalizer, token alignment, and the
// engine wiring (late-bound renderers, name-keyed caches, the LCS cap).

const tag = (html: string): string =>
  JSON.stringify(normalizeHtml(html).map((t) => (t.tag === '#text' ? t.text : `<${t.tag}>`)))

describe('normalizeHtml lexer', () => {
  it('parses tags with attributes in all quoting styles', () => {
    const tokens = normalizeHtml('<a href="x y" z=\'1\' w>')
    const a = tokens[0]
    expect(a?.tag).toBe('a')
    expect(a?.attrs).toEqual([
      { name: 'href', value: 'x y' },
      { name: 'w', value: undefined },
      { name: 'z', value: '1' },
    ])
  })

  it('sorts attributes and normalizes names to lowercase', () => {
    const tokens = normalizeHtml('<a B=2 A=1>')
    expect(tokens[0]?.attrs).toEqual([
      { name: 'a', value: '1' },
      { name: 'b', value: '2' },
    ])
  })

  it('decodes entities in text and attribute values', () => {
    expect(tag('a&amp;b')).toBe('["a&b"]')
    const tokens = normalizeHtml('<a href="x&amp;y">')
    expect(tokens[0]?.attrs[0]).toEqual({ name: 'href', value: 'x&y' })
    // a bogus entity stays literal
    const bogus = normalizeHtml('<a href="&nope;">')
    expect(bogus[0]?.attrs[0]).toEqual({ name: 'href', value: '&nope;' })
  })

  it('drops comments, including unclosed ones', () => {
    expect(tag('a<!-- c -->b')).toBe('["a b"]')
    expect(tag('a<!-- unclosed')).toBe('["a"]')
  })

  it('coalesces adjacent text nodes with a space, except in pre-ish parents', () => {
    expect(tag('a<!-- -->b')).toBe('["a b"]')
    // a lone < that is not a tag becomes text and coalesces the same way
    expect(tag('a<')).toBe('["a <"]')
    // pre-ish parents keep whitespace verbatim
    const pre = normalizeHtml('<pre>  a  </pre>')
    expect(pre[0]?.children[0]?.text).toBe('  a  ')
  })

  it('tolerates nesting slop on closing tags', () => {
    // closing a tag that never opened is dropped
    expect(tag('</div>a')).toBe('["a"]')
    // mismatched nesting pops to the matching name: <b> stays inside <a>
    const slop = normalizeHtml('<a><b></a>')
    expect(slop[0]?.tag).toBe('a')
    expect(slop[0]?.children[0]?.tag).toBe('b')
  })

  it('handles text after the last tag and unterminated tags', () => {
    expect(tag('tail')).toBe('["tail"]')
    expect(tag('a<b')).toBe('["a <b"]')
  })

  it('quoted attribute values may contain > and slashes', () => {
    const tokens = normalizeHtml('<a href="a>b" x="1/">')
    expect(tokens[0]?.tag).toBe('a')
    expect(tokens[0]?.attrs[0]).toEqual({ name: 'href', value: 'a>b' })
  })

  it('boolean attributes normalize to valueless', () => {
    const tokens = normalizeHtml('<input checked disabled="">')
    expect(tokens[0]?.attrs).toEqual([
      { name: 'checked', value: undefined },
      { name: 'disabled', value: undefined },
    ])
  })

  it('text-align styles and align attributes normalize to align', () => {
    const tokens = normalizeHtml('<td style="text-align: center">')
    expect(tokens[0]?.attrs).toEqual([{ name: 'align', value: 'center' }])
    const upper = normalizeHtml('<td align="RIGHT">')
    expect(upper[0]?.attrs).toEqual([{ name: 'align', value: 'right' }])
    // other styles survive untouched
    const other = normalizeHtml('<td style="color: red">')
    expect(other[0]?.attrs).toEqual([{ name: 'style', value: 'color: red' }])
  })

  it('self-closed tags do not nest', () => {
    const tokens = normalizeHtml('<a/><b>x</b>')
    expect(tokens.map((t) => t.tag)).toEqual(['a', 'b'])
    // x ended up inside <b>, not beside it
    expect(tokens[1]?.children[0]?.text).toBe('x')
  })

  it('non-tag input after < is dropped, and bare text survives', () => {
    // a name that does not start with a letter is not a tag; the lexer drops
    // it and the surrounding texts coalesce
    expect(tag('a<1>b')).toBe('["a b"]')
  })
})

describe('engine wiring', () => {
  it('profiles render and tokenize through the late-bound api', () => {
    expect(commonmarkProfile.render('# h')).toContain('<h1>')
    expect(gfmProfile.render('~~s~~')).toContain('<del>')
    const tokenize = gfmProfile.tokens
    expect(tokenize).toBeDefined()
    const tokens = tokenize?.('# h') ?? []
    expect(tokens[0]?.tag).toBe('h1')
  })

  it('throws when the renderer was never bound (import cycle guard)', async () => {
    // compare.ts binds its renderer lazily through api.ts; a fresh module
    // registry without api.ts imported must throw instead of crashing
    vi.resetModules()
    const compareFresh = await import('../../src/compare')
    expect(() => compareFresh.commonmarkProfile.render('x')).toThrow(/bindRenderer/)
    expect(() => compareFresh.commonmarkProfile.tokens?.('x')).toThrow(/bindRenderer/)
    // restore the binding for the rest of the suite by importing api
    await import('../../src/api')
    expect(() => commonmarkProfile.render('x')).not.toThrow()
  })

  it('compare skips an engine named like the baseline', () => {
    const custom: Engine = { name: 'nitpicky/commonmark', render: () => '<p>same</p>' }
    const report = compare('x', [custom, gfmProfile])
    // the custom engine was skipped (same name as the default baseline)
    expect(report.engineNames).toEqual(['nitpicky/commonmark', 'nitpicky/gfm'])
    expect(report.divergences.length).toBe(0)
  })

  it('compare reuses the token tree for same-named engines', () => {
    const a: Engine = { name: 'dup', render: () => '<p>a</p>' }
    const renderB = vi.fn(() => '<p>b</p>')
    const b: Engine = { name: 'dup', render: renderB }
    // the second engine with the same name hits the cache: its render is
    // never called (only the first one's tree is diffed against baseline)
    const report = compare('x', [a, b])
    expect(renderB).not.toHaveBeenCalled()
    expect(report.divergences.length).toBeGreaterThan(0)
  })

  it('compare reports divergences with spans from our tokens', () => {
    const weird: Engine = { name: 'weird', render: () => '<p>other</p>' }
    const report = compare('# hello', [weird])
    expect(report.divergences.length).toBeGreaterThan(0)
    expect(report.divergences[0]?.engines).toEqual(['nitpicky/commonmark', 'weird'])
  })

  it('setBaselineName changes the divergence descriptions', () => {
    setBaselineName('mine')
    const weird: Engine = { name: 'weird', render: () => '<p>other</p>' }
    const report = compare('# hello', [weird])
    expect(report.divergences[0]?.description).toContain('mine')
    // the engines field keeps the real engine names
    expect(report.divergences[0]?.engines).toEqual(['nitpicky/commonmark', 'weird'])
    setBaselineName('baseline')
  })

  it('the LCS alignment falls back to a flat diff past its size cap', () => {
    // 2000+ tokens on both sides trips the n*m cap: every token pairs as
    // missing/extra instead of running the quadratic DP
    const md = Array.from({ length: 2300 }, (_, i) => `**b${i}**`).join(' ')
    const weird: Engine = { name: 'weird', render: () => '<p>other</p>' }
    const report = compare(md, [weird])
    expect(report.divergences.length).toBeGreaterThan(1100)
  })
})

describe('alignment internals', () => {
  it('the LCS alignment falls back to a flat diff past its size cap', () => {
    // 2000+ tokens on BOTH sides trips the n*m cap: every token pairs as
    // missing/extra instead of running the quadratic DP
    const md = Array.from({ length: 2300 }, (_, i) => `**b${i}**`).join(' ')
    const big = `<p>${Array.from({ length: 2300 }, (_, i) => `<b>w${i}</b>`).join('')}</p>`
    const weird: Engine = { name: 'weird', render: () => big }
    const report = compare(md, [weird])
    expect(report.divergences.length).toBeGreaterThan(1100)
  })

  it('insertions before matching content pair as extra tokens', () => {
    const weird: Engine = { name: 'weird', render: () => '<b>x</b><p>a</p>' }
    const report = compare('a', [weird])
    expect(report.divergences.some((d) => d.description.includes('other engine renders <b>'))).toBe(
      true,
    )
  })

  it('baseline-only trailing tokens drain as missing after the engine tree runs out', () => {
    // the engine renders only the first paragraph: after the matched <p> the
    // engine side is exhausted, and the trailing baseline <p> drains through
    // the post-loop missing arm instead of the in-loop one
    const weird: Engine = { name: 'weird', render: () => '<p>a</p>' }
    const report = compare('a\n\nb', [weird])
    expect(report.divergences.some((d) => d.description.includes('renders <p>'))).toBe(true)
    expect(report.divergences.some((d) => d.description.includes('other engine renders'))).toBe(
      false,
    )
  })

  it('the attr sort comparator sees both orderings', () => {
    const tokens = normalizeHtml('<a z=1 a=2>')
    expect(tokens[0]?.attrs).toEqual([
      { name: 'a', value: '2' },
      { name: 'z', value: '1' },
    ])
  })

  it('a closing tag with no > is dropped silently', () => {
    expect(tag('</div')).toBe('[]')
  })

  it('text nodes inside pre-ish parents coalesce without a space', () => {
    const pre = normalizeHtml('<pre>a<!-- -->b</pre>')
    expect(pre[0]?.children[0]?.text).toBe('ab')
  })
})
