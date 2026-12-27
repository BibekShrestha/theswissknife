import { parseRegex } from './syntax/parser'

export interface BlockingFlag {
  flag: 'u' | 'v'
  /** The pattern also uses syntax that only works with the flag, so dropping it changes what matches. */
  needed: boolean
}

/** Escapes that mean something else without u or v: \p{…}, \u{…}, \q{…}. */
const UNICODE_ESCAPE = /^\\[pPuq]\{$/

/** A class holding whole classes, as in [[a-z][0-9]], once escapes are gone; without v its first ] ends it. */
const NESTED_CLASS = /\[(?:[^[\]]*\[[^[\]]*\])+[^[\]]*\]/

/**
 * The u or v flag when it is all that makes an invalid pattern invalid: both
 * refuse escapes like \- and \_ that JavaScript otherwise accepts.
 */
export function blockingFlag(pattern: string, flags: string): BlockingFlag | null {
  const flag = flags.includes('u') ? 'u' : flags.includes('v') ? 'v' : null
  if (!flag || parseRegex(pattern, flags).ok || !parseRegex(pattern, flags.replace(flag, '')).ok) return null
  const escapes = pattern.match(/\\[^]\{?/g) ?? []
  // A character past U+FFFF is two units without the flag, so [😀] would match half of it.
  const needed = escapes.some((escape) => UNICODE_ESCAPE.test(escape)) || /[\u{10000}-\u{10FFFF}]/u.test(pattern) || (flag === 'v' && (/--|&&/.test(pattern) || NESTED_CLASS.test(pattern.replace(/\\[^]/g, ''))))
  return { flag, needed }
}
