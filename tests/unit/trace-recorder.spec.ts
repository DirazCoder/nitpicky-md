import { describe, expect, it } from 'vitest'
import { createRecorder } from '../../src/trace'

// the recorder caps events so a pathological document can't balloon memory
// (see trace.ts). the cap is a branch like any other: it needs a test that
// actually crosses 1_000_000 pushes.

describe('createRecorder', () => {
  it('records pushed events and exposes them', () => {
    const rec = createRecorder()
    rec.push({ construct: 'atx-heading', phase: 'block', verdict: 'rejected', start: 0 })
    rec.push({ construct: 'fenced-code', phase: 'block', verdict: 'accepted', start: 3 })
    expect(rec.events).toHaveLength(2)
    expect(rec.events[0]?.construct).toBe('atx-heading')
  })

  it('stops recording after a million events', () => {
    const rec = createRecorder()
    const ev = { construct: 'text', phase: 'inline' as const, verdict: 'accepted' as const }
    // one past the cap: the last push must be dropped
    const total = 1_000_001
    for (let i = 0; i < total; i++) rec.push(ev)
    expect(rec.events).toHaveLength(1_000_000)
  }, 30_000)
})
