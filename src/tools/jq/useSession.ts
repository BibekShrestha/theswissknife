import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearSetAside,
  decodeShareHash,
  holdsWork,
  loadInitialState,
  loadSetAside,
  sameState,
  saveState,
  setAsideSaved,
  type AppState,
  type SaveResult,
} from './persist'

const SAVE_DELAY_MS = 500
const MAX_KEPT = 10

/**
 * What storage does not hold, kept while the page is open so a visit to
 * another tool doesn't drop it. `kept`: the user's sessions that something
 * else replaced, latest last. `unsaved`: the current one, when too large.
 */
const memory: { kept: AppState[] | null; unsaved: AppState | null } = { kept: null, unsaved: null }

function initialKept(): AppState[] {
  const aside = loadSetAside()
  return aside ? [aside] : []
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
  const [kept, setKeptState] = useState(() => (memory.kept ??= initialKept()))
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
  /** An example, a cleared session or a link as it arrived — not worth keeping. */
  const untouched = useRef<AppState | null>(null)
  /** What the share fragment in the address bar describes. */
  const inUrl = useRef<AppState | null>(null)

  const setKept = useCallback((next: AppState[]) => {
    memory.kept = next
    setKeptState(next)
  }, [])

  const flush = useCallback(() => {
    if (!dirty.current) return
    dirty.current = false
    if (fromLink.current) setAsideSaved()
    fromLink.current = false
    const state = latest.current
    const result = saveState(inputLostRef.current && !state.input ? { ...state, inputLost: true } : state)
    settled.current = state
    memory.unsaved = result === 'saved' ? null : state
    setSaveResult(result)
  }, [])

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

  const isOwnWork = (state: AppState) =>
    holdsWork(state) && !(untouched.current && sameState(state, untouched.current))

  /** Swap in something the user did not type, keeping what they had. `own`: the new input is theirs too (a file). */
  const replace = useCallback(
    (next: Partial<AppState>, { own = false } = {}) => {
      const before = latest.current
      const after = { ...before, ...next }
      if (sameState(before, after)) return
      if (isOwnWork(before)) setKept([...memory.kept!, before].slice(-MAX_KEPT))
      untouched.current = own ? null : after
      show(after)
    },
    [setKept, show],
  )

  /** Back to the last session replaced. Work done since goes to the far end of the list, so it can be reached again. */
  const restore = useCallback(() => {
    const before = latest.current
    const rest = memory.kept!.slice()
    const back = rest.pop()
    if (!back) return
    setKept(isOwnWork(before) ? [before, ...rest] : rest)
    const aside = loadSetAside()
    if (aside && sameState(aside, back)) clearSetAside()
    untouched.current = null
    fromLink.current = false
    show(back)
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
      replace(st)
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
