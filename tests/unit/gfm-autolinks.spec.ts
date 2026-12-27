import { describe, expect, it } from 'vitest'
import { gfmAutolinkAt, gfmEmailAt } from '../../src/gfm/autolinks'

// gfm extended autolinks: www./http://https://ftp:// at a boundary plus bare
// emails. the boundary rules, trailing punctuation, paren balancing and the
// underscore-in-last-two-segments rule are where this one lives or dies.

describe('gfmAutolinkAt scheme and boundary rules', () => {
  it('matches www, http, https and ftp at a boundary', () => {
    expect(gfmAutolinkAt('www.example.com', 0)?.destination).toBe('http://www.example.com')
    expect(gfmAutolinkAt('http://a.io', 0)?.destination).toBe('http://a.io')
    expect(gfmAutolinkAt('https://a.io', 0)?.variant).toBe('uri')
    expect(gfmAutolinkAt('ftp://a.io', 0)?.variant).toBe('uri')
    // after whitespace, after * _ ~ ( is also a boundary
    expect(gfmAutolinkAt('see www.example.com', 4)?.variant).toBe('www')
    expect(gfmAutolinkAt('*www.example.com', 1)?.variant).toBe('www')
    expect(gfmAutolinkAt('_www.example.com', 1)?.variant).toBe('www')
    expect(gfmAutolinkAt('~www.example.com', 1)?.variant).toBe('www')
    expect(gfmAutolinkAt('(www.example.com', 1)?.variant).toBe('www')
  })

  it('mid-word is not a boundary', () => {
    expect(gfmAutolinkAt('awww.example.com', 1)).toBeNull()
    expect(gfmAutolinkAt('xhttp://a.io', 1)).toBeNull()
  })

  it('no scheme, no autolink', () => {
    expect(gfmAutolinkAt('example.com', 0)).toBeNull()
    expect(gfmAutolinkAt('httpx://a.io', 0)).toBeNull()
  })

  it('www. alone at the end of input is not an autolink', () => {
    expect(gfmAutolinkAt('www.', 0)).toBeNull()
  })

  it('a domain after www. must be valid (one dot minimum)', () => {
    expect(gfmAutolinkAt('www.a', 0)).toBeNull()
    expect(gfmAutolinkAt('www.-', 0)).toBeNull()
  })

  it('uri schemes need a real domain too', () => {
    expect(gfmAutolinkAt('http://', 0)).toBeNull()
    expect(gfmAutolinkAt('http://a', 0)).toBeNull()
    expect(gfmAutolinkAt('http://.', 0)).toBeNull()
  })

  it('trailing punctuation is trimmed, parens balance', () => {
    expect(gfmAutolinkAt('http://a.io.', 0)?.end).toBe(11)
    expect(gfmAutolinkAt('http://a.io?', 0)?.end).toBe(11)
    expect(gfmAutolinkAt('http://a.io,', 0)?.end).toBe(11)
    expect(gfmAutolinkAt('http://a.io:', 0)?.end).toBe(11)
    expect(gfmAutolinkAt('http://a.io!', 0)?.end).toBe(11)
    expect(gfmAutolinkAt('http://a.io*', 0)?.end).toBe(11)
    // '_' in the path is trailing punctuation; in the domain it would kill it
    expect(gfmAutolinkAt('http://a.io/x_', 0)?.end).toBe(13)
    expect(gfmAutolinkAt('http://a.io~', 0)?.end).toBe(11)
    // unmatched closing paren is cut
    expect(gfmAutolinkAt('http://a.io/b)', 0)?.end).toBe(13)
    // matched parens stay
    expect(gfmAutolinkAt('http://a.io/(b)', 0)?.end).toBe(15)
  })

  it('an entity-looking tail is not part of the link', () => {
    expect(gfmAutolinkAt('http://a.io/&amp;', 0)?.end).toBe(12)
    expect(gfmAutolinkAt('http://a.io/x&amp;', 0)?.end).toBe(13)
    // &#41; has no alphanumeric run reaching an &, so it stays in the link
    expect(gfmAutolinkAt('http://a.io/x&#41;', 0)?.end).toBe(18)
  })

  it('a trailing period of the domain is not part of it', () => {
    expect(gfmAutolinkAt('http://a.b.', 0)?.end).toBe(10)
    expect(gfmAutolinkAt('http://a.b/c.', 0)?.end).toBe(12)
  })

  it('underscores in the last two segments kill the domain', () => {
    expect(gfmAutolinkAt('http://a.b_c', 0)).toBeNull()
    expect(gfmAutolinkAt('http://a_b.c', 0)).toBeNull()
    // an underscore in an earlier segment is fine
    expect(gfmAutolinkAt('http://a_b.c.d', 0)?.end).toBe(14)
  })

  it('the path runs until whitespace or <', () => {
    expect(gfmAutolinkAt('http://a.io/x y', 0)?.end).toBe(13)
    expect(gfmAutolinkAt('http://a.io/x\ny', 0)?.end).toBe(13)
    expect(gfmAutolinkAt('http://a.io/x\ty', 0)?.end).toBe(13)
    expect(gfmAutolinkAt('http://a.io/x<y', 0)?.end).toBe(13)
  })
})

describe('gfmEmailAt', () => {
  it('matches an email with a dot in the domain', () => {
    expect(gfmEmailAt('a@b.co', 1)).toEqual({ local: 'a', domain: 'b.co' })
    expect(gfmEmailAt('user.name+x@example.io', 11)).toEqual({
      local: 'user.name+x',
      domain: 'example.io',
    })
  })

  it('returns null when not called at @', () => {
    expect(gfmEmailAt('ab.co', 1)).toBeNull()
  })

  it('needs a local part before the @', () => {
    expect(gfmEmailAt(' @b.co', 1)).toBeNull()
  })

  it('the local part must start at a boundary', () => {
    // local part scans back to the string start, which is a boundary
    expect(gfmEmailAt('xa@b.co', 2)).toEqual({ local: 'xa', domain: 'b.co' })
    // '!' is not a boundary character and not part of a local part
    expect(gfmEmailAt('!xa@b.co', 3)).toBeNull()
    // after a space it is a boundary
    expect(gfmEmailAt('x a@b.co', 3)).toEqual({ local: 'a', domain: 'b.co' })
  })

  it('domain needs at least one dot and no empty segments', () => {
    expect(gfmEmailAt('a@b', 1)).toBeNull()
    expect(gfmEmailAt('a@..com', 1)).toBeNull()
    // the second consecutive dot ends the domain; a trailing period is cut
    expect(gfmEmailAt('a@b..com', 1)).toEqual({ local: 'a', domain: 'b' })
  })

  it('a trailing period is not part of the domain', () => {
    expect(gfmEmailAt('a@b.co.', 1)).toEqual({ local: 'a', domain: 'b.co' })
  })

  it('the domain cannot end with - or _', () => {
    expect(gfmEmailAt('a@b.co-', 1)).toBeNull()
    expect(gfmEmailAt('a@b.co_', 1)).toBeNull()
  })
})
