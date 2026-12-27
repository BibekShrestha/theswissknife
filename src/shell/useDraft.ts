import { useCallback, useEffect, useRef, useState } from 'react'
import { carriesSecret } from './secret'

/**
 * `useState` that outlives a visit to another tool. Held in memory only, like
 * handoff.ts: never in the URL or storage, and gone on reload. For a tool's
 * main input and settings — never for a field made for a secret (a key, a
 * password, an OTP seed), which should not outlast the screen it was typed on.
 *
 * A general input can hold one too. So on leaving, a value in which secret.ts
 * recognises a secret is dropped, together with the tool's other drafts (the
 * keys that start with the same `<slug>.`): the tool opens as on a first
 * visit, not with an older input or with settings meant for the lost one.
 *
 * `incoming` is what the visitor asked for in opening the tool (a share link,
 * a hand-off); it wins over what was left here. As a function it gets that and
 * returns it with the link's fields changed. `also` gives another form of the
 * value to search for a secret, such as the text it decodes to.
 */
const drafts = new Map<string, unknown>()
/** Slugs whose state was edited since it last came from a link (or the defaults). */
const edited = new Set<string>()

export function useDraft<T>(key: string, initial: T | (() => T), incoming?: T | ((kept: T) => T), also?: (value: T) => unknown) {
  const [value, setValue] = useState<T>(() => {
    const kept = () => (drafts.has(key) ? drafts.get(key) as T : typeof initial === 'function' ? (initial as () => T)() : initial)
    if (incoming === undefined) return kept()
    return typeof incoming === 'function' ? (incoming as (kept: T) => T)(kept()) : incoming
  })
  useEffect(() => { drafts.set(key, value) }, [key, value])
  const latest = useRef({ value, initial, also })
  latest.current = { value, initial, also }
  // Searched once, on leaving, rather than at every keystroke.
  useEffect(() => () => {
    const { value, initial, also } = latest.current
    if (value === initial) return // an untouched sample is no secret
    if (!carriesSecret(value) && !carriesSecret(also?.(value))) return
    const tool = `${key.split('.')[0]}.`
    for (const other of [...drafts.keys()]) if (other === key || other.startsWith(tool)) drafts.delete(other)
  }, [key])
  return [value, setValue] as const
}

/** For tests, which mount a tool many times and expect a first visit. */
export const clearDrafts = () => {
  drafts.clear()
  edited.clear()
}

/** This history entry's fragment has been read before: the visitor came Back or Forward to it. */
export const wasShown = () => history.state?.shown === true
export const markShown = (url?: string) => history.replaceState({ ...history.state, shown: true }, '', url)

/**
 * For drafts that are also the tool's URL fragment. A link opened or pasted
 * wins over them. An entry this tab has already shown may be older than the
 * edits, so it is read again only while there are none. `linked` is the
 * fragment to start from; call `show` with the state's fragment from an effect,
 * and with anything the fragment had no room for, so that editing it counts.
 */
export function useFragment(slug: string, isLink: (hash: string) => boolean, onLink: (hash: string) => void) {
  const [linked] = useState(() => (isLink(location.hash) && !(wasShown() && edited.has(slug)) ? location.hash : undefined))
  const latest = useRef({ isLink, onLink })
  latest.current = { isLink, onLink }
  /** The fragment of the state as it was read, and the last one shown. */
  const from = useRef<string | null>(null)
  const shown = useRef('')
  const [reads, setReads] = useState(0)

  // A new `show` after each read, so the caller's effect runs even if the state came out the same.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const show = useCallback((fragment: string, omitted = '') => {
    from.current ??= fragment + omitted
    if (fragment + omitted !== from.current) edited.add(slug)
    shown.current = fragment
    if (location.hash !== fragment || !wasShown()) markShown(fragment)
  }, [slug, reads])

  useEffect(() => {
    if (linked !== undefined) edited.delete(slug)
    const onHash = () => {
      const { hash } = location
      if (!latest.current.isLink(hash)) return
      if (wasShown() && edited.has(slug)) return markShown(shown.current)
      edited.delete(slug)
      from.current = null
      setReads((n) => n + 1)
      latest.current.onLink(hash)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [slug, linked])

  return { linked, show }
}
