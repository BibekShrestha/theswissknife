import { describe, expect, it } from 'vitest'
import { tools } from './registry'
import { commands, rank, searchTools, suggestForPath } from './search'
import { matchNames } from './useToolSearch'

const names = (query: string) => rank(commands, query).map((c) => c.name)

describe('commands', () => {
  it('leads with the way back out of a tool', () => {
    expect(commands[0]).toMatchObject({ to: '/', name: 'All tools' })
  })

  it('offers every registered tool', () => {
    expect(commands.slice(1).map((c) => c.to)).toEqual(tools.map((t) => `/${t.slug}`))
  })
})

describe('rank', () => {
  it('shows everything until you type', () => {
    expect(rank(commands, '')).toEqual(commands)
    expect(rank(commands, '   ')).toEqual(commands)
  })

  it('puts a name match first', () => {
    expect(names('jq')[0]).toBe('jq playground')
    expect(names('regex')[0]).toBe('Regex lab')
  })

  it('matches a slug', () => {
    expect(names('html-table')[0]).toBe('HTML table extractor')
  })

  it('matches a word inside the name', () => {
    expect(names('lab')[0]).toBe('Regex lab')
    expect(names('decode')[0]).toBe('JWT decode & generate')
  })

  it('matches a subsequence', () => {
    expect(names('jwtg')[0]).toBe('JWT decode & generate')
  })

  it('falls back to the tagline', () => {
    expect(names('base64')).toContain('Codec studio')
    expect(names('watermark')).toContain('PDF Buddy')
  })

  it('ranks a name hit above a tagline hit', () => {
    // 'convert' is the format converter's slug, a word in the image
    // converter's name, and only tagline text elsewhere
    const hits = names('convert')
    expect(hits.slice(0, 2)).toEqual(['YAML / JSON / TOML converter', 'Image converter'])
    expect(hits.indexOf('Unix time')).toBeGreaterThan(1)
  })

  it('keeps input order when scores tie', () => {
    const tied = ['Alpha', 'Bravo', 'Charlie'].map((name, i) => ({
      to: `/${i}`,
      name,
      hint: 'a shared tagline',
      mark: '·',
    }))
    expect(rank(tied, 'shared').map((c) => c.name)).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })

  it('returns nothing for a query no tool matches', () => {
    expect(rank(commands, 'kubernetes')).toEqual([])
  })

  it('matches letter by letter only when nothing else is found', () => {
    // each of these used to open the wrong tool, spelled out across its name
    expect(names('csr')).toEqual(['SSL certificate verifier'])
    expect(names('hex')).not.toContain('HTML table extractor')
    expect(rank(commands, 'jwtg', false)).toEqual([])
  })

  it('needs every word, except filler', () => {
    expect(names('merge a pdf')[0]).toBe('PDF Buddy')
    expect(names('merge kubernetes')).toEqual([])
    expect(names('to')).toContain('TOTP & HOTP')
    expect(names('⇄')).toEqual([])
  })

  it('puts an earlier word of the name first', () => {
    const at = (query: string, slug: string) => rank(commands, query).findIndex((c) => c.to === `/${slug}`)
    expect(at('date', 'dates')).toBeLessThan(at('date', 'nepali-date'))
    expect(at('json', 'json-types')).toBeLessThan(at('json', 'convert'))
  })

  it('does not find what no tool does', () => {
    for (const query of ['md5', 'heic to jpg', 'xlsx', 'dwg', 'word to pdf', 'video']) expect(names(query), query).toEqual([])
  })

  it('ignores case and surrounding space', () => {
    expect(names('  JQ  ')[0]).toBe('jq playground')
  })
})

describe('suggestForPath', () => {
  const slugs = (path: string) => suggestForPath(path).map((tool) => tool.slug)

  it('suggests tools named by a word of the path', () => {
    expect(slugs('jwt-decoder')).toEqual(['jwt'])
    expect(slugs('jwt-xyz')).toEqual(['jwt'])
    expect(slugs('jwtdecode')).toEqual(['jwt'])
    expect(slugs('pdfs/merge')).toEqual(['pdf'])
  })

  it('ignores taglines, categories and one-letter words', () => {
    expect(slugs('a-the')).toEqual([])
    expect(slugs('docs/intro')).toEqual([])
    expect(slugs('offline')).toEqual([])
  })

  it('caps the list at three', () => {
    expect(slugs('c-co-con-conv').length).toBeLessThanOrEqual(3)
    expect(slugs('converter')).toHaveLength(3)
  })

  it('does not stretch a loose subsequence over a multi-word path', () => {
    // Stray words like "users" and "admin" used to match tool names letter by letter.
    expect(slugs('api/v1/users')).toEqual([])
    expect(slugs('wp-admin/login.php')).toEqual([])
    // Both can format JSON.
    expect(slugs('tools/json-format')).toEqual(['jq', 'convert'])
    expect(slugs('assets/index-abc.js')).toEqual([])
    expect(slugs('signin')).toEqual([])
  })

  it('knows the everyday names the search knows', () => {
    expect(slugs('base64')).toEqual(['codec'])
    expect(slugs('sha256sum')).toEqual(['hash'])
    expect(slugs('sha512sums')).toEqual(['hash'])
    expect(slugs('epoch-converter')).toEqual(['time'])
    expect(slugs('merge-pdf')).toEqual(['pdf'])
    expect(slugs('2fa')).toEqual(['otp'])
    expect(slugs('x509')).toEqual(['ssl'])
  })
})

describe('the landing and sidebar filter', () => {
  const images = tools.filter((tool) => tool.category === 'image')

  it('matches by name, slug and category until the search has loaded', () => {
    const slugs = (query: string) => matchNames(query).map((tool) => tool.slug)
    expect(slugs('playground')).toEqual(['jq'])
    expect(slugs('html-table')).toEqual(['html-table'])
    expect(slugs('data')).toContain('jq')
    expect(slugs('webassembly')).toEqual([])
  })

  it('matches tagline words and the category’s display name once loaded', () => {
    expect(searchTools('autocomplete').map((tool) => tool.slug)).toContain('jq')
    // The heading says "Images"; the id is "image".
    expect(searchTools('images')).toEqual(expect.arrayContaining(images))
  })

  it('matches everything for an empty query', () => {
    expect(matchNames('  ')).toEqual(tools)
    expect(searchTools('  ')).toEqual(tools)
  })
})
