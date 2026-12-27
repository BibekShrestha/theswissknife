/**
 * The open database outlives the page that shows it. App unmounts a tool as
 * soon as another one is picked, so its state and the runner — whose worker
 * holds the database, edits included — live in this module and the tool
 * reattaches to them when it is opened again. Memory only: a reload or a
 * closed tab still ends it, which the beforeunload prompt below asks about.
 *
 * Because state is written here and not to a component, a query or an import
 * that finishes while another tool is showing still lands.
 */
import { useSyncExternalStore, type SetStateAction } from 'react'
import type { DbInfo, Page, SchemaObject, ScriptResult } from './engine'
import { beforeUnloadHandler } from './guard'
import type { DraftItem, ImportRun, ImportTarget } from './ImportPanel'
import { createSqliteRunner, type SqliteRunner } from './runner'
import type { FileHeader, Sort } from './sql'

export interface Draft {
  items: DraftItem[]
  target: ImportTarget
  emptyAsNull: boolean
  /** Why the last attempt did not finish — a cancel or an error. */
  outcome: string | null
}

export interface Opened {
  name: string
  /** null for a new empty database. */
  size: number | null
  header: FileHeader | null
}

export interface Session {
  opened: Opened | null
  opening: boolean
  info: DbInfo | null
  schema: SchemaObject[]
  counts: Record<string, number | null | undefined>
  tab: 'browse' | 'sql'
  table: string | null
  sort: Sort | null
  offset: number
  page: Page | null
  pageError: string | null
  total: number | null
  sql: string
  script: ScriptResult | null
  running: boolean
  dirty: boolean
  /** Edits not yet exported — what closing, opening another file or leaving the page would lose. */
  unsaved: boolean
  /** An export is waiting or running; closing now would stop its worker and lose the file. */
  exporting: boolean
  notice: string | null
  /** Bumped whenever the data may have changed, so the browser refetches its page. */
  generation: number
  draft: Draft | null
  importRun: ImportRun | null
}

const initial = (): Session => ({
  opened: null,
  opening: false,
  info: null,
  schema: [],
  counts: {},
  tab: 'sql',
  table: null,
  sort: null,
  offset: 0,
  page: null,
  pageError: null,
  total: null,
  sql: '',
  script: null,
  running: false,
  dirty: false,
  unsaved: false,
  exporting: false,
  notice: null,
  generation: 0,
  draft: null,
  importRun: null,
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

/** setTable, setSort, …: like useState's setters, one per field, but they work after unmount too. */
export const setters = Object.fromEntries(
  (Object.keys(session) as (keyof Session)[]).map((key) => [`set${key[0].toUpperCase()}${key.slice(1)}`, setter(key)]),
) as unknown as Setters

let runner: SqliteRunner | null = null

/** The one runner. Its worker only starts with the first request. */
export function getRunner(): SqliteRunner {
  return (runner ??= createSqliteRunner(
    () => new Worker(new URL('./sqlite.worker.ts', import.meta.url), { type: 'module' }),
  ))
}

/** Stops the worker and frees the database with it. The next getRunner() starts afresh. */
export function disposeRunner() {
  runner?.dispose()
  runner = null
}

/** On leaving the tool: a worker that holds nothing the user could come back to is stopped. */
export function releaseIfIdle() {
  if (!session.opened && !session.opening && !session.draft) disposeRunner()
}

// Registered for the tab's lifetime, not the tool's: the edits are still here
// to lose while another tool is showing.
window.addEventListener('beforeunload', beforeUnloadHandler(() => session.unsaved))
