import { describe, expect, it } from 'vitest'
import * as entry from '../../src/index'

// the package entry point re-exports the public api; importing it executes
// every re-export line, so this file also owns its coverage.

describe('src/index entry point', () => {
  it('re-exports the functions the README documents', () => {
    for (const name of [
      'parse',
      'render',
      'renderNode',
      'parseFull',
      'analyze',
      'explain',
      'formatExplanation',
      'compare',
      'commonmarkProfile',
      'gfmProfile',
      'childNodes',
    ]) {
      expect((entry as Record<string, unknown>)[name], `missing export ${name}`).toBeDefined()
    }
  })

  it('actually parses and renders markdown', () => {
    expect(entry.render('# hi')).toContain('<h1>')
    const para = entry.parse('*x*').children[0]
    expect(para?.type).toBe('paragraph')
    expect(para?.type === 'paragraph' ? para.children[0]?.type : undefined).toBe('emphasis')
  })
})
