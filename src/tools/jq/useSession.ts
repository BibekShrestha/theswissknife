import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addsNothing,
  decodeShareHash,
  holdsWork,
  keep,
  loadInitialState,
  loadSaved,
  loadSetAside,
  sameState,
  saveState,
  setAsideSaved,
  updateSetAside,
  type AppState,
  type SaveResult,
} from './persist'

const SAVE_DELAY_MS = 500

/**
 * What storage does not hold, kept while the page is open so a visit to
 * another tool doesn't drop it. `kept`: the user's sessions that something
 * else replaced, latest last. `unsaved`: the current one, when too large.
 * `untouched`: an example, a cleared session or a link as it arrived — not
 * worth keeping.
 */
const memory: { kept: AppState[] | null; unsaved: AppState | null; untouched: AppState | null } = {
  kept: null,
  unsaved: null,
  untouched: null,
}

function dropFragment() {
  history.replaceState(null, '', location.pathname + location.search)
}

/** The playground's filter, input and options: loading, autosave, share links and restore. */
export function useSession() {
  const [initial] = useState(() => memory.unsaved ?? loadInitialState())
  const [filter, setFilter] = useState(initial.filter)
  const [input, setInput] = useState(initial.input)
  const [options, setOptions] = useState(initial.options)
  const [autoRun, setAutoRun] = useState(initial.autoRun)
  const [kept, setKeptState] = useState(
    // The one storage gave back is on screen, so there is nothing to restore it from.
    () => (memory.kept = (memory.kept ?? loadSetAside()).filter((s) => !sameState(s, initial))),
  )
  const [saveResult, setSaveResult] = useState<SaveResult>('saved')
  const [inputLost, setInputLost] = useState('inputLost' in initial)

  const session = useMemo<AppState>(() => ({ filter, input, options, autoRun }), [filter, input, options, autoRun])
  const latest = useRef(session)
  latest.current = session
  const inputLostRef = useRef(inputLost)
  inputLostRef.current = inputLost

  /** Needs no saving: what storage holds, or a link nobody has edited. */
  const settled = useRef<AppState | null>(memory.unsaved ? null : session)
  const dirty = useRef(false)
  /** Storage still holds the user's session from before a link was opened. */
  const fromLink = useRef(false)
  /** That session as this page last saw it; another tab may have saved a newer one. */
  const beforeLink = useRef<AppState | null>(null)
  /** What the share fragment in the address bar describes. */
  const inUrl = useRef<AppState | null>(null)

  const setKept = useCallback((next: AppState[]) => {
    memory.kept = next
    setKeptState(next)
  }, [])

  const flush = useCallback(() => {
    if (!dirty.current) return
    dirty.current = false
    if (fromLink.current) {
      const saved = setAsideSaved()
      const seen = beforeLink.current
      if (saved && !saved.inputLost && !(seen && sameState(saved, seen))) setKept(keep(memory.kept!, saved))
    }
    fromLink.current = false
    const state = latest.current
    const result = saveState(inputLostRef.current && !state.input ? { ...state, inputLost: true } : state)
    settled.current = state
    memory.unsaved = result === 'saved' ? null : state
    setSaveResult(result)
  }, [setKept])

  useEffect(() => {
    if (session.input) setInputLost(false)
    if (inUrl.current && !sameState(session, inUrl.current)) {
      // Edited since: a reload must bring back the edits, not the link again.
      inUrl.current = null
      dropFragment()
    }
    dirty.current = !settled.current || !sameState(session, settled.current)
    if (!dirty.current) return
    const t = setTimeout(flush, SAVE_DELAY_MS)
    return () => clearTimeout(t)
  }, [session, flush])

  // Leaving within the save delay must not lose the last keystrokes.
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  const show = useCallback((state: AppState) => {
    setFilter(state.filter)
    setInput(state.input)
    setOptions(state.options)
    setAutoRun(state.autoRun)
  }, [])

  const isOwnWork = (state: AppState) => holdsWork(state) && !(memory.untouched && sameState(state, memory.untouched))

  /**
   * Swap in something the user did not type, keeping what they had. `own`: the
   * new input is theirs too (a file). `link`: storage keeps what they had.
   */
  const replace = useCallback(
    (next: Partial<AppState>, { own = false, link = false } = {}) => {
      const before = latest.current
      const after = { ...before, ...next }
      if (sameState(before, after)) return
      if (isOwnWork(before)) {
        if (!link) {
          flush()
          setAsideSaved()
          // Another tab may have saved something else there, so not just what was stored.
          updateSetAside({ add: before })
          settled.current = null // storage no longer holds a current session
          dirty.current = true
        }
        setKept(keep(memory.kept!, before))
      }
      memory.untouched = own ? null : after
      show(after)
    },
    [flush, setKept, show],
  )

  /**
   * Back to the last session replaced. Work done since goes to the far end of
   * the list, so it can be reached again, and to storage, where it just was.
   * With a link open, what another tab saved since comes first.
   */
  const restore = useCallback(() => {
    const before = latest.current
    const rest = memory.kept!.filter((s) => !sameState(s, before))
    let back = rest.pop()
    if (back) {
      if (fromLink.current && beforeLink.current && sameState(back, beforeLink.current)) {
        const saved = loadSaved()
        if (saved && !saved.inputLost && holdsWork(saved) && !addsNothing(saved, back)) {
          rest.push(back)
          back = saved
        }
      }
      const own = isOwnWork(before) && !addsNothing(before, back)
      if (own) rest.unshift(before)
      updateSetAside({ out: back, add: own ? before : undefined })
      memory.untouched = null
      fromLink.current = false
      show(back)
    }
    setKept(rest)
  }, [setKept, show])

  // shared link (#z= gzipped, #s= legacy) — decoded async, wins over storage
  useEffect(() => {
    const hash = location.hash
    if (!hash) return
    let alive = true
    void decodeShareHash(hash).then((st) => {
      if (!st || !alive) return
      inUrl.current = st
      if (sameState(st, latest.current)) return
      flush()
      settled.current = st
      fromLink.current = true
      beforeLink.current = latest.current
      replace(st, { link: true })
    })
    return () => {
      alive = false
    }
  }, [flush, replace])

  const noteShared = useCallback((state: AppState) => {
    inUrl.current = state
  }, [])

  const saveNote =
    saveResult === 'without-input'
      ? 'Input too large to save: a reload keeps only the filter and options'
      : saveResult === 'failed'
        ? 'Not saved: browser storage is full or blocked'
        : inputLost && !input
          ? 'Your last input was too large to save. Load it again.'
          : null

  return {
    session,
    setFilter,
    setInput,
    setOptions,
    setAutoRun,
    replace,
    canRestore: kept.length > 0,
    restore,
    saveNote,
    noteShared,
  }
}
