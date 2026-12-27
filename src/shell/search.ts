import { tools, type ToolMeta } from './registry'
import { keywords, taglines } from './tool-copy'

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

const FILLER = 'a an and for from how in into my of on online or the to with'.split(' ')

const split = (text = '') => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** The words that carry the query. One that is all filler ("to", on the way to "toml") keeps them. */
function terms(query: string): string[] {
  const all = split(query)
  const rest = all.filter((word) => !FILLER.includes(word))
  return rest.length ? rest : all
}

/** Where `term` starts a word, earliest first and half a step worse unless it is the whole word ("pdfs" is "pdf"). */
function position(text: string, term: string): number {
  const words = split(text)
  const whole = (word: string) => word === term || `${word}s` === term
  const at = words.findIndex((word) => word.startsWith(term) || whole(word))
  if (at < 0) return Infinity
  return words.some(whole) ? at : at + 0.5
}

/**
 * How far one word is from a command, lower is better: its slug typed out,
 * then its name, then slug words and keywords, then the tagline. Earlier words
 * count for more, so a tool's keywords go in tool-copy.ts most important first.
 */
function distance({ to, name, hint, keywords = '', category = '' }: Command, term: string): number {
  if (to === `/${term}`) return 0
  return Math.min(
    1 + position(name, term),
    20 + position(`${to} ${keywords} ${category}`, term) / 100,
    40 + position(hint, term) / 100,
  )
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

/**
 * Every word of the query must start a word of the command. Best match first;
 * ties keep input order so the list never jitters. Only when nothing matches
 * does `loose` try names letter by letter.
 */
export function rank(list: Command[], query: string, loose = true): Command[] {
  if (!query.trim()) return list
  const wanted = terms(query)
  if (!wanted.length) return []
  const phrase = wanted.join(' ')
  // A phrase from the keywords says which way round: "json to csv" is not the CSV viewer.
  const listed = ({ keywords }: Command) =>
    wanted.length > 1 && !!keywords?.split(',').some((entry) => terms(entry).join(' ').startsWith(phrase))
  const found = list
    .map((command) => ({
      command,
      distance: wanted.reduce((sum, term) => sum + distance(command, term), listed(command) ? -25 : 0),
    }))
    .filter((row) => row.distance < Infinity)
    .sort((a, b) => a.distance - b.distance)
    .map((row) => row.command)
  if (found.length || !loose) return found
  return list.filter(({ name }) => isSubsequence(name.toLowerCase(), wanted.join('')))
}

const toTools = (list: Command[]) => list.map(({ to }) => tools.find((tool) => to === `/${tool.slug}`)!)

/** Tools matching a filter, best first; all of them, in registry order, while it is empty. */
export const searchTools = (query: string): ToolMeta[] => toTools(rank(commands.slice(1), query))

/** "jwtdecode" or "sha256sum": the word starts with a slug, or with a keyword too long to be chance. */
const glued = ({ to, keywords }: Command, word: string) =>
  word.startsWith(to.slice(1)) || split(keywords).some((key) => key.length > 4 && word.startsWith(key))

/**
 * Tools for a mistyped path: what the search finds for its words, else those
 * that match the most of them ("jwt-xyz" suggests JWT). Taglines and
 * categories are ignored so a stray word doesn't match half the site, and a
 * path of several words never matches letter by letter: that turned
 * "/api/v1/users" into Markdown.
 */
export function suggestForPath(path: string, limit = 3): ToolMeta[] {
  const list = commands.slice(1).map((command) => ({ ...command, hint: '', category: '' }))
  const wanted = split(path).filter((word) => word.length > 1 && !FILLER.includes(word))
  if (!wanted.length) return []
  const found = rank(list, wanted.join(' '), false)
  if (found.length) return toTools(found.slice(0, limit))
  const rows = list.map((command) => ({
    command,
    // two letters of a longer path are chance too: "/assets/x.js" is not about JSON
    words: wanted.filter((word) => word.length > 2 && (distance(command, word) < Infinity || glued(command, word))).length,
  }))
  const most = Math.max(...rows.map((row) => row.words))
  const partly = most
    ? rows.filter((row) => row.words === most).map((row) => row.command)
    : wanted.length === 1 ? rank(list, wanted[0]) : []
  return toTools(partly.slice(0, limit))
}
