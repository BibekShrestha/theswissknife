import { describe, expect, it } from 'vitest'
import { tools } from './registry'
import { commands, rank, searchTools, suggestForPath } from './search'
import { matchNames } from './useToolSearch'

const names = (query: string) => rank(commands, query).found.map((c) => c.name)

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
    expect(rank(commands, '').found).toEqual(commands)
    expect(rank(commands, '   ').found).toEqual(commands)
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
    expect(rank(tied, 'shared').found.map((c) => c.name)).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })

  it('returns nothing for a query no tool matches', () => {
    expect(names('kubernetes')).toEqual([])
  })

  it('matches letter by letter only when nothing else is found', () => {
    // each of these used to open the wrong tool, spelled out across its name
    expect(names('csr')).toEqual(['SSL certificate verifier'])
    expect(names('hex')).not.toContain('HTML table extractor')
  })

  it('needs every word, except filler', () => {
    for (const query of ['merge a pdf', 'merge pdf files', 'a free online tool to merge PDFs in my browser']) {
      expect(rank(commands, query), query).toMatchObject({ found: [{ to: '/pdf' }], partial: false })
    }
    expect(names('to')).toContain('TOTP & HOTP')
    expect(names('⇄')).toEqual([])
  })

  it('puts an earlier word of the name first', () => {
    const at = (query: string, slug: string) => rank(commands, query).found.findIndex((c) => c.to === `/${slug}`)
    expect(at('date', 'dates')).toBeLessThan(at('date', 'nepali-date'))
    expect(at('json', 'json-types')).toBeLessThan(at('json', 'convert'))
  })

  it('does not find what no tool does', () => {
    for (const query of ['md5', 'xlsx', 'dwg', 'video']) expect(names(query), query).toEqual([])
    for (const query of ['heic to jpg', 'word to pdf', 'md5 hash']) expect(rank(commands, query).partial, query).toBe(true)
  })

  it('reads split and joined spellings as one', () => {
    const exact = { 'x.509': 'ssl', 'X 509': 'ssl', 'base 64': 'codec', 'base-64 decode': 'codec', 'sha 512': 'hash', qrcode: 'qr', mergepdf: 'pdf' }
    for (const [query, slug] of Object.entries(exact)) expect(rank(commands, query).found[0]?.to, query).toBe(`/${slug}`)
    expect(rank(commands, 'x.509 pem').partial).toBe(false)
    expect(rank(commands, 'base 64').partial).toBe(false)
  })

  it('falls back to the tools with the most words, and says so', () => {
    expect(rank(commands, 'merge kubernetes')).toMatchObject({ found: [{ to: '/pdf' }], partial: true })
    expect(rank(commands, 'yaml kubernetes merge pdf')).toMatchObject({ found: [{ to: '/pdf' }], partial: true })
    // one letter must be a whole word, and a word only a tagline has doesn't count
    expect(rank(commands, 'zebra protobuf')).toMatchObject({ found: [{ to: '/binary' }], partial: true })
    expect(rank(commands, 'zebra q')).toEqual({ found: [], partial: false })
    expect(rank(commands, 'zebra autocomplete')).toEqual({ found: [], partial: false })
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
    expect(slugs('tools/json-format')).toEqual(['convert', 'jq'])
    expect(slugs('assets/index-abc.js')).toEqual([])
    expect(slugs('signin')).toEqual([])
  })

  it('says nothing about paths any site has', () => {
    const paths = `
      reset-password change-password forgot-password password/reset privacy privacy-policy contact contact-us config
      configuration support login logout about about-us terms terms-of-service account settings search api/users user/settings
      register signup sign-up sign-in profile dashboard help faq docs documentation documents download blog news home index.html
      sitemap.xml robots.txt feed phone event events secret hosts email verify-email verification code calendar map maps location
      links logo.png join network schedule test license export preview form data status security pricing cart checkout landing
      timeline careers team en fr de static/js/main.js .env oauth/token link-checker password-generator generate-password password-checker
    `.trim().split(/\s+/)
    expect(paths.filter((path) => slugs(path).length).map((path) => `${path}: ${slugs(path)}`)).toEqual([])
  })

  it('knows the everyday names the search knows', () => {
    // ordinary words that together are one of our phrases, and near spellings
    expect(slugs('contact-card')).toEqual(['qr'])
    expect(slugs('one-time-password')).toEqual(['otp'])
    expect(slugs('nepali-calendar')).toEqual(['nepali-date'])
    expect(slugs('password-protect-pdf')).toEqual(['pdf'])
    expect(slugs('x.509')).toEqual(['ssl'])
    expect(slugs('base-64')).toEqual(['codec'])
    expect(slugs('mergepdf')).toEqual(['pdf'])
    expect(slugs('jsontocsv')).toContain('jq')
    expect(slugs('regx')).toEqual(['regex'])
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
    expect(searchTools('autocomplete').found.map((tool) => tool.slug)).toContain('jq')
    // The heading says "Images"; the id is "image".
    expect(searchTools('images').found).toEqual(expect.arrayContaining(images))
  })

  it('matches everything for an empty query', () => {
    expect(matchNames('  ')).toEqual(tools)
    expect(searchTools('  ').found).toEqual(tools)
  })
})
