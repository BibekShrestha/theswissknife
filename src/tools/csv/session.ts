/**
 * The open file outlives the page that shows it. App unmounts a tool as soon
 * as another one is picked ("Query with SQL" does exactly that), so the text,
 * the parsed rows with their edits and the view settings live in this module
 * and are there again when the tool is reopened. Memory only: a reload or a
 * closed tab still ends it, which the beforeunload prompt below asks about.
 */
import { useSyncExternalStore, type SetStateAction } from 'react'
import type { Encoding } from './decode'
import type { Cursor } from './Grid'
import type { ParseResult } from './parse'
import type { Format } from './serialize'
import type { Filter, Sort } from './view'

export interface Origin {
  name: string
  bytes: number
  encoding: Encoding
  fromBom: boolean
}

/** What `parsed` was read from. */
export interface ParseInput {
  text: string
  delimiter: string
  quote: string
  comment: string
  skipEmptyLines: boolean
  trim: boolean
}

/** A changed cell, with its row as it was before: rows are replaced, never written to. */
export interface CellEdit {
  row: number
  column: number
  cells: string[]
  width: number
}

export interface Session {
  text: string
  origin: Origin | null
  sourceOpen: boolean
  delimiterChoice: string
  quote: string
  comment: string
  skipEmptyLines: boolean
  trim: boolean
  headerChoice: 'auto' | 'yes' | 'no'
  optionsOpen: boolean
  query: string
  caseSensitive: boolean
  searchColumn: number
  sort: Sort | null
  filters: Filter[]
  groupBy: number
  collapsed: ReadonlySet<string>
  cursor: Cursor | null
  format: Format
  inferTypes: boolean
  /** Cells changed since the text was parsed, oldest first; they exist only in `parsed`. */
  edits: CellEdit[]
  /** Edits no download has saved yet — what a reload or a closed tab would lose. */
  unsaved: boolean
  parsed: ParseResult
  /** null when `parsed` must be read again even if its input is the same. */
  parsedFrom: ParseInput | null
  parsing: boolean
  parseMs: number
  widths: number[]
  /** The rows `widths` were measured on. */
  widthsFor: { rows: string[][]; bodyStart: number } | null
}

export const EMPTY: ParseResult = { rows: [], width: 0, issues: [], raggedRows: 0 }

const initial = (): Session => ({
  text: '',
  origin: null,
  sourceOpen: false,
  delimiterChoice: 'auto',
  quote: '"',
  comment: '',
  skipEmptyLines: true,
  trim: false,
  headerChoice: 'auto',
  optionsOpen: false,
  query: '',
  caseSensitive: false,
  searchColumn: -1,
  sort: null,
  filters: [],
  groupBy: -1,
  collapsed: new Set(),
  cursor: null,
  format: 'csv',
  inferTypes: true,
  edits: [],
  unsaved: false,
  parsed: EMPTY,
  parsedFrom: null,
  parsing: false,
  parseMs: 0,
  widths: [],
  widthsFor: null,
})

let session = initial()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function replace(next: Session) {
  session = next
  listeners.forEach((listener) => listener())
}

/** Everything as of now — outside a render, where useSession()'s copy may be old. */
export const getSession = (): Session => session

export const useSession = (): Session => useSyncExternalStore(subscribe, getSession)

type Setters = { [K in keyof Session as `set${Capitalize<K>}`]: (next: SetStateAction<Session[K]>) => void }

const setter =
  <K extends keyof Session>(key: K) =>
  (next: SetStateAction<Session[K]>) => {
    const value = typeof next === 'function' ? next(session[key]) : next
    if (!Object.is(value, session[key])) replace({ ...session, [key]: value })
  }

/** setText, setSort, …: like useState's setters, one per field, but they work after unmount too. */
export const setters = Object.fromEntries(
  (Object.keys(session) as (keyof Session)[]).map((key) => [`set${key[0].toUpperCase()}${key.slice(1)}`, setter(key)]),
) as unknown as Setters

/** Lets go of everything: the text, the rows, the edits and the settings. */
export const clearSession = () => replace(initial())

/** Puts back what getSession() returned earlier, edits and view included. */
export const restoreSession = replace

/** Asks the browser to confirm a reload or a closed tab while there are cell edits not yet downloaded. */
export function beforeUnload(event: BeforeUnloadEvent) {
  if (!session.unsaved) return
  event.preventDefault()
  // Older browsers only prompt when returnValue is set.
  event.returnValue = ''
}

// Registered for the tab's lifetime, not the tool's: the edits are still here
// to lose while another tool is showing.
window.addEventListener('beforeunload', beforeUnload)
