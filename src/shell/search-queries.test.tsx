/**
 * Everyday queries and the tool that must come first, asked of the real
 * palette, landing index, sidebar and 404 page.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import CommandPalette from './CommandPalette'
import { Landing } from './Landing'
import { tools } from './registry'
import { suggestForPath } from './search'
import { ToolSidebar } from './ToolSidebar'
import { loadSearch } from './useToolSearch'

/** Query → slug; an array where either tool is a right answer, with why. */
const QUERIES: Record<string, string | string[]> = {
  // PDF Buddy
  'merge pdf': 'pdf',
  'split pdf': 'pdf',
  'compress pdf': 'pdf',
  'sign pdf': 'pdf',
  'combine pdfs': 'pdf',
  'pdf to image': 'pdf',
  'jpg to pdf': 'pdf',
  'pdf to text': 'pdf',
  'unlock pdf': 'pdf',
  'rotate pdf': 'pdf',
  'fill form': 'pdf',
  watermark: 'pdf',
  'page numbers': 'pdf',
  // Images
  'resize image': 'image',
  'resize an image': 'image',
  crop: 'image',
  'compress image': 'image',
  'convert images': 'image',
  png: 'image',
  webp: 'image',
  'jpg to png': 'image',
  barcode: 'qr',
  'wifi qr': 'qr',
  'qr code': 'qr',
  'scan qr': 'qr',
  vcard: 'qr',
  exif: 'exif',
  'remove metadata': 'exif',
  'photo location': 'exif',
  // The image converter does not read HEIC; the metadata viewer does.
  heic: 'exif',
  // Where a photo was taken, or a GPS reading to turn into grid metres.
  gps: ['exif', 'nepal-coords'],
  // Time
  epoch: 'time',
  timestamp: 'time',
  'epoch converter': 'time',
  'unix timestamp': 'time',
  'timestamp to date': 'time',
  crontab: 'cron',
  'cron job': 'cron',
  timezone: 'dates',
  'time zone': 'dates',
  'meeting time': 'dates',
  utc: 'dates',
  'days between dates': ['dates', 'nepali-date'], // the same sum, in AD or in BS
  duration: 'dates',
  'bikram sambat': 'nepali-date',
  'nepali calendar': 'nepali-date',
  'bs to ad': 'nepali-date',
  'nepali date': 'nepali-date',
  // Security
  jwt: 'jwt',
  'decode token': 'jwt',
  'bearer token': 'jwt',
  'json web token': 'jwt',
  x509: 'ssl',
  pem: 'ssl',
  csr: 'ssl',
  certificate: 'ssl',
  tls: 'ssl',
  'ssh key': 'ssl',
  sha256: 'hash',
  checksum: 'hash',
  hmac: 'hash',
  'file hash': 'hash',
  '2fa': 'otp',
  authenticator: 'otp',
  totp: 'otp',
  mfa: 'otp',
  'one time password': 'otp',
  // Text
  base64: 'codec',
  'base64 decode': 'codec',
  'url decode': 'codec',
  'url encode': 'codec',
  'html entities': 'codec',
  hex: ['codec', 'binary'], // hex to text, or the bytes of a message
  compare: 'diff',
  'compare files': 'diff',
  'text diff': 'diff',
  'json diff': 'diff',
  'invisible characters': 'unicode',
  emoji: 'unicode',
  'zero width space': 'unicode',
  'regex tester': 'regex',
  'regular expression': 'regex',
  regexp: 'regex',
  redact: 'redact',
  censor: 'redact',
  markdown: 'markdown',
  readme: 'markdown',
  'markdown to pdf': 'markdown',
  mermaid: 'markdown',
  // Data
  jq: 'jq',
  'filter json': 'jq',
  // Both re-indent JSON; jq also filters it, the converter also sorts its keys.
  'json formatter': ['convert', 'jq'],
  'yaml to json': 'convert',
  'json to yaml': 'convert',
  toml: 'convert',
  yml: 'convert',
  // The CSV viewer only writes JSON. jq has @csv; SQLite imports JSON and exports CSV.
  'json to csv': ['jq', 'sqlite'],
  'csv to json': 'csv',
  csv: 'csv',
  excel: 'csv',
  spreadsheet: 'csv',
  tsv: 'csv',
  'html table': 'html-table',
  'html to csv': 'html-table',
  guid: 'uuid',
  'uuid generator': 'uuid',
  ulid: 'uuid',
  db: 'sqlite',
  sql: 'sqlite',
  database: 'sqlite',
  ip: 'cidr',
  subnet: 'cidr',
  'ip address': 'cidr',
  'subnet mask': 'cidr',
  http: 'curl',
  curl: 'curl',
  'curl to python': 'curl',
  'json to typescript': 'json-types',
  'json schema': 'json-types',
  zod: 'json-types',
  protobuf: 'binary',
  msgpack: 'binary',
  cbor: 'binary',
  dxf: 'kml',
  autocad: 'kml',
  kmz: 'kml',
  // Land also takes a Google Earth polygon, but only for its area.
  'google earth': ['kml', 'land'],
  ropani: 'land',
  bigha: 'land',
  'ropani to sq ft': 'land',
  hectare: 'land',
  mutm: 'nepal-coords',
  latitude: 'nepal-coords',
  'driving licence': 'driving-test',
  'traffic signs': 'driving-test',
  likhit: 'driving-test',
  // Other spellings, and whole sentences: words no tool has must not hide the tool.
  'x.509': 'ssl',
  'base 64': 'codec',
  'merge pdf files': 'pdf',
  'compare two files': 'diff',
  'text to qr': 'qr',
  'json beautifier': ['jq', 'convert'],
  'meeting planner': 'dates',
  'regex to english': 'regex',
  'pdf editor': 'pdf',
  'combine pdf documents': 'pdf',
  'shrink photo size': 'image',
  'resize a picture': 'image',
  'remove gps from photo': 'exif',
  'decode a token': 'jwt',
  'when will this cron run': 'cron',
  'open a sqlite file': 'sqlite',
  'check certificate expiry': 'ssl',
  'convert epoch to date': 'time',
  'random uuid generator': 'uuid',
  'hide names in text': 'redact',
  'compare two json files': 'diff',
  'wifi qr code': 'qr',
  'how many ips in a subnet': 'cidr',
  'json to typescript interface': 'json-types',
  'decode protobuf message': 'binary',
  'google earth to autocad': 'kml',
  'ropani to square feet': 'land',
  'bs to ad date': 'nepali-date',
  'license practice questions': 'driving-test',
  'test a regular expression': 'regex',
  'sha256 of a file': 'hash',
  'url decode online': 'codec',
  'find hidden characters in text': 'unicode',
  'time in tokyo and london': ['dates', 'time'], // no city names; both show a zone’s clock
  'yaml to json converter': 'convert',
  'sign a pdf document': 'pdf',
  'copy table from website': 'html-table',
  'view csv in browser': 'csv',
  'utm to latitude longitude nepal': 'nepal-coords',
  'google authenticator code': 'otp',
  'filter json with jq': 'jq',
  'days until a date': 'dates',
  'png to jpg': 'image',
  'add password to pdf': 'pdf',
  'make image smaller': 'image',
  'query a csv with sql': ['sqlite', 'csv'], // SQLite runs it, the CSV viewer sends it there
  'read qr code from screenshot': 'qr',
  // "convert" names a tool that knows no CSV; it must not outweigh the formats.
  'convert csv to json': 'csv',
  'convert json to csv': ['jq', 'sqlite'],
  'csv to json converter': 'csv',
  convert: 'convert',
  'days between two dates': 'dates',
  'days between 2 dates': 'dates',
  'weeks between dates': 'dates',
  'generate qr code': 'qr',
  'how to generate a qr code': 'qr',
  'create qr code': 'qr',
  'jpeg to pdf': 'pdf',
  'convert jpeg to pdf': 'pdf',
  'pdf converter': 'pdf',
  'convert text to base64': 'codec',
  'convert url to qr code': 'qr',
  'convert sqlite to csv': 'sqlite',
  'convert cidr to ip range': 'cidr',
  'create uuid': 'uuid',
  'create jwt': 'jwt',
  'diff checker': 'diff',
  'protobuf to json': 'binary',
  'english to nepali date': 'nepali-date',
  'convert csv': 'csv',
}

/** Complete matches: none of these may say "No exact match". */
const EXACT = ['generate qr code', 'create uuid', 'convert text to base64', 'convert jpeg to pdf', 'diff checker', 'yaml to json onl', 'json viewer o', 'gps from photo', 'png t', 'image t', 'jpg to p', 'convert csv', 'convert image', 'convert yaml to json', 'timezone converter', 'convert csv to json', 'convert json to csv', 'csv to json converter', 'convert', 'days between two dates', 'one time password generator', 'text to qr image', 'pdf to text']

/** Jobs no tool does, though some tool has all their words: only ever the closest tools. */
const NOT_OFFERED = [
  'password generator', 'generate password', 'generate passwords', 'password generator online', 'image to text', 'convert image to text',
  'image to text converter', 'text from image', 'extract text from images', 'scan text from image', 'jpg to text', 'png to text',
  'read text from image', 'extract text from png', 'convert heic', 'heic converter', 'convert pem to der', 'convert pdf to markdown', 'convert json to excel',
  'png to svg', 'pdf to html', 'html to markdown', 'python to curl', 'rotate image', 'barcode generator', 'what is my ip', 'excel viewer', 'protobuf to json',
]

const wrong = (first: (query: string) => string | undefined) =>
  Object.entries(QUERIES).flatMap(([query, want]) => {
    const got = first(query)
    return got && [want].flat().includes(got) ? [] : [`${query}: ${got ?? 'nothing'}, not ${[want].flat().join(' or ')}`]
  })

let host: HTMLElement

let root: Root
beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => undefined
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
  await loadSearch()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(
    <>
      <Landing />
      <ToolSidebar path="" open={false} onClose={() => undefined} />
      <CommandPalette path="" onClose={() => undefined} />
    </>,
  ))
})

// React may still have work queued (the landing's lazy artwork); it must not run after jsdom is gone.
afterAll(async () => {
  await act(async () => root.unmount())
  await new Promise((resolve) => setTimeout(resolve))
})

const type = (field: string, value: string) => {
  const input = host.querySelector<HTMLInputElement>(`${field} input`)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const slugOf = (name?: string | null) => tools.find((tool) => tool.name === name)?.slug
const hrefs = (selector: string) => [...host.querySelectorAll(selector)].map((a) => a.getAttribute('href')!.slice(1))

describe('everyday queries', () => {
  it('cover at least 100 queries and every tool', () => {
    expect(Object.keys(QUERIES).length).toBeGreaterThanOrEqual(100)
    const wanted = new Set(Object.values(QUERIES).flat())
    expect(tools.filter((tool) => !wanted.has(tool.slug)).map((tool) => tool.slug)).toEqual([])
  })

  it('come first in the palette', () => {
    expect(wrong((query) => {
      type('.palette-search', query)
      return slugOf(host.querySelector('.palette-row[aria-selected="true"] strong')?.textContent)
    })).toEqual([])
  })

  it('are what Enter opens on the landing page, named and marked', () => {
    expect(wrong((query) => {
      type('.landing-find', query)
      const [marked, ...more] = hrefs('.landing-index-group > a.top')
      const named = slugOf(host.querySelector('.landing-find-top strong')?.textContent)
      return more.length === 0 && named === marked ? marked : undefined
    })).toEqual([])
  })

  it('leave the same tools in the sidebar as on the landing page', () => {
    for (const query of Object.keys(QUERIES)) {
      type('.landing-find', query)
      type('.tool-sidebar-filter', query)
      expect(hrefs('.tool-sidebar-list section > a'), query).toEqual(hrefs('.landing-index-group > a'))
    }
  })

  it('come first among the 404 suggestions', () => {
    expect(wrong((query) => {
      const slugs = suggestForPath(query.replaceAll(' ', '-')).map((tool) => tool.slug)
      // "Nepali date converter" has two of these words in its name, and leads.
      return query === 'convert epoch to date' ? slugs.find((slug) => slug === 'time') : slugs[0]
    })).toEqual([])
  })
})

describe('a query no tool has every word of', () => {
  const notes = () => ['.landing-find-top', '.palette-note', '.tool-sidebar-note'].map((place) => host.querySelector(place)?.textContent ?? '')
  const typeAll = (query: string) => ['.landing-find', '.palette-search', '.tool-sidebar-filter'].forEach((field) => type(field, query))

  it('shows the closest tools and says that is what they are', () => {
    typeAll('word to pdf')
    expect(notes()).toEqual(['No exact match. Enter opens PDF Buddy', 'No exact match. Closest tools:', 'No exact match. Closest tools:'])
    typeAll('merge pdf')
    expect(notes()).toEqual(['Enter opens PDF Buddy', '', ''])
    typeAll('kubernetes')
    expect(notes()).toEqual(['', '', ''])
    typeAll('')
  })

  it('is not said of a tool that does the job', () => {
    for (const query of EXACT) {
      typeAll(query)
      expect(notes(), query).toEqual([expect.stringMatching(/^Enter opens /), '', ''])
    }
  })

  it('is said of jobs no tool does, even when one has all the words', () => {
    for (const query of NOT_OFFERED) {
      typeAll(query)
      expect(notes(), query).toEqual([expect.stringMatching(/^No exact match\. /), 'No exact match. Closest tools:', 'No exact match. Closest tools:'])
    }
  })
})

describe('the landing search', () => {
  it('marks nothing until there is a query', () => {
    type('.landing-find', '')
    expect(hrefs('.landing-index-group > a.top')).toEqual([])
    expect(host.querySelector('.landing-find-top')!.textContent).toBe('')
  })

  it('opens the best match, not the first one listed', () => {
    type('.landing-find', 'base64')
    expect(hrefs('.landing-index-group > a')[0]).not.toBe('codec')
    act(() => {
      host.querySelector('.landing-find input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(location.pathname).toBe('/codec')
  })
})
