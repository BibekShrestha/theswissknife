import { tools, type ToolMeta } from './registry'
import { keywords, notOffered, taglines } from './tool-copy'

/**
 * The one matcher behind the palette, the landing index, the sidebar and the
 * 404 suggestions. A lazy shell chunk (with ./tool-copy), so neither the
 * matching nor the words it matches weigh on first paint.
 */

export interface Command {
  /** Route this command navigates to. */
  to: string
  name: string
  hint: string
  mark: string
  keywords?: string
  category?: string
}

/**
 * Home leads, so the way back out of a tool is the first thing in the list
 * rather than something to remember.
 */
export const commands: Command[] = [
  { to: '/', name: 'All tools', hint: 'Back to the landing page', mark: '⌂', keywords: 'home' },
  ...tools.map(({ slug, name, mark, category }) => ({
    to: `/${slug}`,
    name,
    hint: taglines[slug],
    mark,
    keywords: keywords[slug],
    category,
  })),
]

/** Words between the ones that matter, and what every tool here is ("a free online tool to …"). */
const FILLER =
  'a an and are as at browser by can do file files for free from how i in into is it make me my of on online or that the this to tool tools what when with you your'.split(' ')

/** "create a uuid" is a "UUID generator": one word that starts both "generate" and "generator". */
const MAKE = 'create generate generator make maker'.split(' ')

const split = (text = '') => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** The words that carry the query. One that is all filler ("to", on the way to "toml") keeps them. */
function terms(query: string): string[] {
  const all = split(query).map((word) => (MAKE.includes(word) ? 'generat' : word))
  const rest = all.filter((word) => !FILLER.includes(word))
  return rest.length ? rest : all
}

/** "convert csv to json" asks for "csv to json"; "convert" on its own is a query. */
function withoutConvert(words: string[]): string[] {
  const rest = words.filter((word) => !word.startsWith('convert'))
  return rest.length ? rest : words
}

/** "pdfs" is "pdf". */
const same = (term: string, word: string) => term === word || term === `${word}s`

/**
 * Where `term` starts a word, earliest first and half a step worse unless it is
 * the whole word. Two words also count as one: "qrcode" is "QR code".
 */
function position(text: string, term: string, whole = false): number {
  const words = split(text)
  const find = (test: (word: string) => boolean) =>
    words.findIndex((word, i) => test(word) || (i + 1 < words.length && test(word + words[i + 1])))
  const exact = find((word) => same(term, word))
  const at = whole ? exact : find((word) => word.startsWith(term) || same(term, word))
  if (at < 0) return Infinity
  return exact < 0 ? at + 0.5 : at
}

/**
 * How far one word is from a command, lower is better: its slug typed out,
 * then its name, then slug words and keywords, then the tagline. Earlier words
 * count for more, so a tool's keywords go in tool-copy.ts most important first.
 */
function distance({ to, name, hint, keywords = '', category = '' }: Command, term: string, whole = false): number {
  if (to === `/${term}`) return 0
  return Math.min(
    1 + position(name, term, whole),
    20 + position(`${to} ${keywords} ${category}`, term, whole) / 100,
    40 + position(hint, term, whole) / 100,
  )
}

interface Fit { missed: number; distance: number }
const closer = (a: Fit, b: Fit) => a.missed - b.missed || a.distance - b.distance

/** The best reading of the words: each on its own, joined to the next ("base 64", "x.509") or left out. */
function fit(words: string[], cost: (term: string) => number): Fit {
  const best: Fit[] = [{ missed: 0, distance: 0 }]
  words.forEach((word, i) => {
    const options = [{ missed: best[i].missed + 1, distance: best[i].distance }]
    const add = (from: Fit, by: number) => { if (by < Infinity) options.push({ missed: from.missed, distance: from.distance + by }) }
    add(best[i], cost(word))
    if (i > 0) add(best[i - 1], cost(words[i - 1] + word))
    best.push(options.sort(closer)[0])
  })
  return best[words.length]
}

/** A phrase from the keywords says which way round: "json to csv" is not the CSV viewer. */
const listed = ({ keywords }: Command, words: string[]) =>
  words.length > 1 && !!keywords?.split(',').some((entry) => terms(entry).join(' ').startsWith(words.join(' ')))

/**
 * The commands leaving out the fewest words, best first; none when nothing
 * fits. Ties keep input order. "convert" may be left out if that finds the
 * rest; `unsure` when nothing then says the tool found does convert it.
 */
function closest(list: Command[], words: string[], cost: (command: Command, term: string) => number): { missed: number; found: Command[]; unsure?: boolean } {
  const rows = list.map((command) => {
    const { missed, distance } = fit(words, (term) => cost(command, term))
    return { command, missed, distance: listed(command, words) ? distance - 25 : distance }
  })
  const missed = Math.min(words.length, ...rows.map((row) => row.missed))
  const job = withoutConvert(words)
  if (job.length < words.length) {
    const rest = closest(list, job, cost)
    const sure = !rest.missed && listed(rest.found[0], job)
    if (sure || (missed && !rest.missed)) return { ...rest, unsure: !sure }
  }
  const fits = missed < words.length ? rows.filter((row) => row.missed === missed).sort(closer) : []
  return { missed, found: fits.map((row) => row.command) }
}

/** "jwtg" finds "JWT decode & generate"; the first letters must agree. */
function isSubsequence(haystack: string, needle: string): boolean {
  if (haystack[0] !== needle[0]) return false
  let i = 0
  for (const ch of haystack) {
    if (ch === needle[i]) i++
    if (i === needle.length) return true
  }
  return false
}

/** All its words are here, but in tools that do something else ("image to text" is no QR code). */
function isNotOffered(words: string[]): boolean {
  const job = withoutConvert(words)
  return notOffered.split(',').some((entry) => {
    const wanted = terms(entry)
    return wanted.length === job.length && wanted.every((word) => job.some((term) => (term.length > 3 && word.startsWith(term)) || same(term, word)))
  })
}

export interface Results<T> {
  found: T[]
  /** No tool does all of it; these have the most of its words, and the page says so. */
  partial: boolean
}

/**
 * Every word of the query must start a word of the command. When no command has
 * them all, those with the most: there only keywords and names count, since a
 * stray word is in some tagline, and one or two letters must be a whole word.
 * With nothing at all, names are tried letter by letter.
 */
export function rank(list: Command[], query: string): Results<Command> {
  if (!query.trim()) return { found: list, partial: false }
  const words = terms(query)
  if (!words.length) return { found: [], partial: false }
  const all = closest(list, words, distance)
  if (all.missed && words.length > 1 && FILLER.some((filler) => filler.startsWith(words[words.length - 1]))) {
    const typed = rank(list, words.slice(0, -1).join(' ')) // "online" is on its way
    if (!typed.partial && typed.found.length) return typed
  }
  if (!all.missed) return { found: all.found, partial: !!all.unsure || isNotOffered(words) }
  const { found } = closest(
    list.map((command) => ({ ...command, hint: '', category: '' })),
    words,
    (command, term) => distance(command, term, term.length < 3),
  )
  if (found.length) return { found: found.map(({ to }) => list.find((command) => command.to === to)!), partial: true }
  return { found: list.filter(({ name }) => isSubsequence(name.toLowerCase(), words.join(''))), partial: false }
}

const toTools = (list: Command[]) => list.map(({ to }) => tools.find((tool) => to === `/${tool.slug}`)!)

/** Tools matching a filter, best first; all of them, in registry order, while it is empty. */
export function searchTools(query: string): Results<ToolMeta> {
  const { found, partial } = rank(commands.slice(1), query)
  return { found: toTools(found), partial }
}

/** Words of ours that any site has in its paths, or that any tool could have in its name: alone they point to nothing. */
const SITE_WORDS =
  'batch broadcast calculator calendar car change checker claims code config contact data document email event export form generate generator headers hosts join js license link location logo maker map network now password phone preview privacy query quiz reader remove schedule secret sensitive signature sms test validator verification website'.split(' ')
const ordinary = (term: string) => SITE_WORDS.some((word) => same(term, word))

const vocabulary = new Set(commands.flatMap(({ name, keywords }) => split(`${name} ${keywords}`)))

/** "jwtdecode" or "sha256sums": one of our words, then another, or anything after one with a digit in it. */
const glued = (term: string, word: string) =>
  word.length > 2 && !ordinary(word) && term.startsWith(word) && (/\d/.test(word) || vocabulary.has(term.slice(word.length)))

/** "regx": one letter left out. */
const typo = (term: string, word: string) => term.length > 2 && term.length === word.length - 1 && isSubsequence(word, term)

/**
 * How far one word of a path is from a command. Stricter than the search,
 * because nobody asked for a tool: a keyword entry counts only when the path
 * has all of it, so "/contact" is not "contact card".
 */
function pathDistance({ to, name, keywords = '' }: Command, term: string, path: string[]): number {
  const known = !ordinary(term)
  if (known) {
    const named = distance({ to, name, hint: '', mark: '' }, term, term.length < 3)
    if (named < Infinity) return named
  }
  const alone = known && path.includes(term) // not two words that fit() joined
  const at = keywords.split(',').findIndex((entry) => {
    const words = terms(entry)
    if (known && same(term, split(entry).join(''))) return true
    if (words.length === 1) return alone && glued(term, words[0])
    return words.some((word) => same(term, word)) && words.every((word) => path.some((part) => same(part, word)))
  })
  if (at >= 0) return 20 + at / 100
  return alone && [to.slice(1), ...split(name)].some((word) => glued(term, word) || typo(term, word)) ? 30 : Infinity
}

/** Tools for a mistyped path: those that match the most of its words, less an extension ("/index.html" is no HTML table). */
export function suggestForPath(path: string, limit = 3): ToolMeta[] {
  const words = split(path.replace(/\.[a-z]+$/i, '')).filter((word) => !FILLER.includes(word))
  const { found } = closest(commands.slice(1), words, (command, term) => pathDistance(command, term, words))
  return toTools(found.slice(0, limit))
}
