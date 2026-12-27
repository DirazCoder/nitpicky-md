import { describe, expect, it } from 'vitest'
import { analyze, parse, parseFull, render } from '../../src/api'
import type { BlockNode, CodeBlockNode, TableNode } from '../../src/ast'
import { cellAlignment, parseDelimiterRow, splitTableRow } from '../../src/block/parser'

// block-phase constructs the spec examples don't reach: near-miss emissions
// (internals-level), gfm table interruption, fence content tab handling inside
// containers, and the exported table helpers.

function nearMisses(md: string, dialect: 'commonmark' | 'gfm' = 'gfm'): string[] {
  return parseFull(md, { dialect }).internals.nearMisses.map((nm) => nm.code)
}

// narrow the BlockNode union so typed property access below typechecks
const asTable = (n: BlockNode | undefined): TableNode | undefined =>
  n?.type === 'table' ? n : undefined
const asCodeBlock = (n: BlockNode | undefined): CodeBlockNode | undefined =>
  n?.type === 'code-block' ? n : undefined

describe('near misses surfaced only through internals', () => {
  it('list-nesting-under-indent: a marker one column short of the content indent', () => {
    // inside a quote the ordered item's content sits at column 3; the sibling
    // marker's line lands one short
    expect(nearMisses('> 1. a\n>  2. b')).toEqual(['list-nesting-under-indent'])
    // reaching the content indent continues the item's paragraph instead:
    // hard-wrapped numbers stay text (§5.2: only start-1 lists interrupt)
    expect(nearMisses('> 1. a\n>    2. b')).toEqual(['list-interrupt-needs-start-1'])
    expect(nearMisses('1. a\n2. b')).toEqual([])
  })

  it('fence-close-too-short: shorter closing fence is recorded', () => {
    // the too-short fence never closes the block, so fence-unclosed follows
    expect(nearMisses('````\ncode\n```\n')).toEqual(['fence-close-too-short', 'fence-unclosed'])
  })

  it('fence-close-wrong-char still records (and stays a diagnostic)', () => {
    expect(nearMisses('```\ncode\n~~~\n')).toEqual(['fence-close-wrong-char', 'fence-unclosed'])
    const codes = analyze('```\ncode\n~~~\n').diagnostics.map((d) => d.code)
    expect(codes).toContain('fence-close-wrong-char')
  })
})

describe('fenced code content tab handling', () => {
  it('top-level fences strip up to the fence indent, splitting tabs', () => {
    expect(render('  ```\n\tfoo\n  ```')).toContain('<pre><code>  foo')
    expect(render('```\n\tfoo\n```')).toContain('<pre><code>\tfoo')
  })

  it('container fences use absolute tab stops (cmark parity)', () => {
    // regression: the strip used to compute tab stops relative to the
    // post-prefix slice instead of the absolute column
    expect(render('>  ```\n> \tfoo\n>  ```')).toContain('<pre><code> foo')
    expect(render('>>  ```\n>> \t\tfoo\n>>  ```')).toContain('<pre><code>\tfoo')
    expect(render('>>   ```\n>> \t\tfoo\n>>   ```')).toContain('<pre><code>   foo')
    expect(render('>  ```\n>  \tfoo\n>  ```')).toContain('<pre><code>\tfoo')
  })

  it('info strings decode escapes and entities, and pass through non-entities', () => {
    const info = (md: string): string | undefined =>
      (parse(md).children[0] as { info?: string }).info
    expect(info('``` \\*\nx\n```')).toBe('*')
    expect(info('``` &amp;\nx\n```')).toBe('&')
    expect(info('```&nope;\nx\n```')).toBe('&nope;')
    expect(info('``` js \nx\n```')).toBe('js')
    expect(info('```\nx\n```')).toBeUndefined()
  })
})

describe('gfm table interruption', () => {
  const table = '| a |\n| - |\n'
  it('a table row line does not start a new block', () => {
    const doc = parse(`${table}| b |`, { dialect: 'gfm' })
    const tableNode = asTable(doc.children[0])
    expect(tableNode?.type).toBe('table')
    expect(tableNode?.body).toHaveLength(1)
  })

  it('headings, fences, quotes, html, breaks and list items end a table', () => {
    for (const tail of ['# h', '> q', '```', '<div>', '***', '- item', '    code']) {
      const doc = parse(`${table}${tail}`, { dialect: 'gfm' })
      expect(doc.children.length).toBeGreaterThan(1)
      expect(doc.children[0]?.type).toBe('table')
    }
  })

  it('a blank line ends a table; later content is a sibling', () => {
    const doc = parse(`${table}\ntext`, { dialect: 'gfm' })
    expect(doc.children.map((c) => c.type)).toEqual(['table', 'paragraph'])
  })

  it('malformed delimiter rows record a near miss', () => {
    expect(nearMisses('| a |\n| -x |\n')).toEqual(['table-delimiter-malformed'])
    expect(nearMisses('| a |\n| - |x|\n')).toEqual(['table-delimiter-malformed'])
    // colon-led and dash-led shapes count too
    expect(nearMisses('| a |\n:-x-|-\n')).toEqual(['table-delimiter-malformed'])
    expect(nearMisses('| a |\n-x-|-\n')).toEqual(['table-delimiter-malformed'])
    // count mismatch fires only when the header has a pipe
    expect(nearMisses('| a |\n| - | - |\n')).toEqual(['table-cell-count-mismatch'])
    // rows that don't look delimiter-ish at all don't fire
    expect(nearMisses('| a |\n| == |\n')).toEqual([])
    expect(nearMisses('| a |\n|')).toEqual([])
  })

  it('table rows pad missing cells and drop excess ones', () => {
    const doc = parse('| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |', { dialect: 'gfm' })
    const tbl = asTable(doc.children[0])
    expect(tbl?.body[0]?.children).toHaveLength(2)
    expect(tbl?.body[1]?.children).toHaveLength(2)
  })
})

describe('splitTableRow', () => {
  it('splits on unescaped pipes', () => {
    expect(splitTableRow('a|b|c')).toEqual({
      cells: ['a', 'b', 'c'],
      starts: [0, 2, 4],
    })
  })

  it('leading and trailing pipes are structural', () => {
    expect(splitTableRow('|a|b|')).toEqual({ cells: ['a', 'b'], starts: [1, 3] })
  })

  it('escaped pipes are content', () => {
    expect(splitTableRow('a\\|b')).toEqual({ cells: ['a|b'], starts: [0] })
    expect(splitTableRow('|a\\||b|')).toEqual({ cells: ['a|', 'b'], starts: [1, 5] })
  })

  it('empty cells between pipes are kept', () => {
    expect(splitTableRow('||').cells).toEqual([''])
    expect(splitTableRow('|a||b|').cells).toEqual(['a', '', 'b'])
  })
})

describe('parseDelimiterRow and cellAlignment', () => {
  it('delimiter rows: valid, invalid, empty', () => {
    expect(parseDelimiterRow('-|-')).toEqual(['-', '-'])
    expect(parseDelimiterRow(' :-: ')).toEqual([' :-: '])
    expect(parseDelimiterRow('|a|-|')).toBeNull()
    expect(parseDelimiterRow('')).toBeNull()
    expect(parseDelimiterRow('|')).toBeNull()
  })

  it('every alignment shape', () => {
    expect(cellAlignment('---')).toBe('none')
    expect(cellAlignment(':---')).toBe('left')
    expect(cellAlignment('---:')).toBe('right')
    expect(cellAlignment(':---:')).toBe('center')
  })
})

describe('block structure corners', () => {
  it('a blank line carrying a container marker still extends the containers', () => {
    // "> " is blank after the marker; the quote span must still cover it
    const doc = parse('> x\n> \n> y')
    expect(doc.children[0]?.type).toBe('blockquote')
    expect(doc.children.length).toBe(1)
  })

  it('setext underline after link reference definitions stays text (example 216)', () => {
    const doc = parse('[foo]: /url\n===')
    expect(doc.children.map((c) => c.type)).toEqual(['link-reference-definition', 'paragraph'])
  })

  it('indented code: trailing blank lines are not content and shrink the span', () => {
    const doc = parse('    code\n\n\ntext')
    const codeBlock = doc.children[0]
    expect(codeBlock?.type).toBe('code-block')
    expect(codeBlock?.span.end.line).toBe(1)
  })

  it('blank lines inside an item that stay wide enough keep code content', () => {
    const doc = parse('- ```\n\n      wide\n\n  ```')
    const item = doc.children[0]?.type === 'list' ? doc.children[0].children[0] : undefined
    const code = asCodeBlock(item?.children[0])
    expect(code?.type).toBe('code-block')
    expect(code?.literal).toBe('\n    wide\n\n')
  })

  it('indented code keeps blank-line remainders only when wide enough', () => {
    // 6-space blank keeps its 2-space remainder; a 3-space blank contributes
    // nothing (cmark parity on both)
    const wide = asCodeBlock(parse('    code\n      \n    more').children[0])
    const narrow = asCodeBlock(parse('    code\n   \n    more').children[0])
    expect(wide?.literal).toBe('code\n  \nmore\n')
    expect(narrow?.literal).toBe('code\n\nmore\n')
  })

  it('a fence at EOF with no content produces an empty literal', () => {
    const doc = parse('```')
    expect(asCodeBlock(doc.children[0])?.literal).toBe('')
    expect(doc.children[0]?.type).toBe('code-block')
  })

  it('tight and loose lists', () => {
    const tight = parse('- a\n- b')
    expect((tight.children[0] as { tight: boolean }).tight).toBe(true)
    const loose = parse('- a\n\n- b')
    expect((loose.children[0] as { tight: boolean }).tight).toBe(false)
  })
})
