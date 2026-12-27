import { useEffect, useState } from 'react'

/**
 * `useState` that outlives a visit to another tool. Held in memory only, like
 * handoff.ts: never in the URL or storage, and gone on reload. For a tool's
 * main input and settings — never for secrets (keys, passwords, OTP seeds),
 * which should not outlast the screen they were typed on.
 *
 * `incoming` is what the visitor asked for in opening the tool (a share link,
 * a hand-off); it wins over what was left here.
 */
const drafts = new Map<string, unknown>()

export function useDraft<T>(key: string, initial: T | (() => T), incoming?: T) {
  const [value, setValue] = useState<T>(() => {
    if (incoming !== undefined) return incoming
    if (drafts.has(key)) return drafts.get(key) as T
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => { drafts.set(key, value) }, [key, value])
  return [value, setValue] as const
}

/** For tests, which mount a tool many times and expect a first visit. */
export const clearDrafts = () => drafts.clear()
