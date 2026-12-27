import { describe, expect, it } from 'vitest'
import { parse, render, renderNode } from '../../src/api'
import { escapeHref, flattenAlt } from '../../src/html'
import type { MdNode, TableCellNode, TableRowNode } from '../../src/ast'

// the html renderer's escape functions and alt flattening, plus the
// renderNode entry points for nodes the public render() never visits on its
// own (bare rows, mismatched alignments).

describe('escapeHref', () => {
  it('keeps the safe ascii allowlist as-is (& escapes to an entity)', () => {
    expect(escapeHref('a-Z09-_.+~!#*,;=@?/:()%')).toBe('a-Z09-_.+~!#*,;=@?/:()%')
    expect(escapeHref('a&b')).toBe('a&amp;b')
  })

  it('escapes & and single quotes as entities', () => {
    expect(escapeHref('a&b')).toBe('a&amp;b')
    expect(escapeHref("a'b")).toBe('a&#x27;b')
  })

  it('percent-encodes spaces, quotes and unsafe ascii', () => {
    expect(escapeHref('a b')).toBe('a%20b')
    expect(escapeHref('a"b')).toBe('a%22b')
    expect(escapeHref('a<b>c')).toBe('a%3Cb%3Ec')
  })

  it('percent-encodes non-ascii as utf-8 bytes', () => {
    expect(escapeHref('é')).toBe('%C3%A9') // 2-byte
    expect(escapeHref('ᐁ')).toBe('%E1%90%81') // 3-byte
    expect(escapeHref('😀')).toBe('%F0%9F%98%80') // 4-byte
  })

  it('newlines become %0A (via a decoded entity in a destination)', () => {
    expect(render('[a](/x&#10;y)')).toContain('href="/x%0Ay"')
  })

  it('apostrophes in urls get entity-escaped', () => {
    expect(render("[a](/x'y)")).toContain('href="/x&#x27;y"')
  })
})

describe('flattenAlt', () => {
  it('concatenates text-ish children and drops raw html', () => {
    const doc = parse('![a `c` <b>d</b> e](/u)')
    const para = doc.children[0]
    const img = para?.type === 'paragraph' ? para.children[0] : undefined
    expect(img?.type).toBe('image')
    expect(flattenAlt((img as { children?: MdNode[] }).children)).toBe('a c d e')
  })

  it('flattens soft and hard line breaks to newlines', () => {
    const soft = render('![a\nb](/u)')
    expect(soft).toContain('alt="a\nb"')
    const hard = render('![a\\\nb](/u)')
    expect(hard).toContain('alt="a\nb"')
    const hardSpaces = render('![a  \nb](/u)')
    expect(hardSpaces).toContain('alt="a\nb"')
  })

  it('returns the empty string for undefined children', () => {
    expect(flattenAlt(undefined)).toBe('')
  })

  it('ignores block nodes passed directly (defensive walk)', () => {
    const heading = parse('# h').children[0]
    // a block node in the alt walk contributes nothing
    expect(flattenAlt(heading ? [heading] : [])).toBe('')
  })
})

describe('renderNode on nodes render() never visits directly', () => {
  it('renders a bare table row as nothing (cells render via the table)', () => {
    const doc = parse('| a | b |\n| - | - |', { dialect: 'gfm' })
    const table = doc.children[0]
    expect(table?.type).toBe('table')
    const row = table?.type === 'table' ? table.header : undefined
    expect(renderNode(row as unknown as MdNode)).toBe('')
  })

  it('renders rows whose cells outnumber the alignments (defensive none)', () => {
    // craft a table whose body row has more cells than the table has
    // alignments; the extra cells render without an align attribute
    const doc = parse('| a |\n| - |\n| b |', { dialect: 'gfm' })
    const table = doc.children[0]
    if (table?.type !== 'table') throw new Error('expected a table')
    const bodyRow = table.body[0]
    const cell = table.header.children[0]
    if (bodyRow === undefined || cell === undefined) {
      throw new Error('expected a body row and a header cell')
    }
    const extraCell = {
      type: 'table-cell',
      rule: 'table-cell',
      span: cell.span,
      children: [{ type: 'text', rule: 'text', span: cell.span, value: 'x' } as never],
    } as never as TableCellNode
    const grown: TableRowNode = { ...bodyRow, children: [...bodyRow.children, extraCell] }
    const grownTable = { ...table, body: [grown] }
    const html = renderNode(grownTable as unknown as MdNode)
    expect(html).toContain('<td>x</td>')
  })
})

describe('renderHtml html-block literal newline handling', () => {
  it('html block literals keep their trailing newline from the parser', () => {
    expect(render('<div>\nx\n</div>\n')).toContain('<div>\nx\n</div>\n')
    expect(render('<div>\nx')).toContain('<div>\nx\n')
  })
})

describe('code block info escaping', () => {
  it('the language class is attribute-escaped', () => {
    expect(render('``` a"&b\ncode\n```')).toContain('class="language-a&quot;&amp;b"')
  })
})
