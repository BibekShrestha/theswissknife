/**
 * The viewer rendered in a DOM over a stand-in Worker that runs the real
 * engine: what survives leaving the tool, and what Close, a hand-off and the
 * Browse exports do.
 * @vitest-environment jsdom
 */
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendTo } from '../../shell/handoff'
import { countRows, introspect, openDatabase, readInfo, readPage, runScript } from './engine'
import { analyze, importTables } from './importer'
import SqliteTool from './index'
import { QUERY_TIMEOUT_MS } from './runner'
import { getSession } from './session'
import type { SqliteReply, SqliteRequest } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
}, 30_000)

/** Set to hold every reply back until it resolves — a slow query. */
let gate: Promise<void> | null = null
/** Requests not answered yet. */
let busy = 0
const workers: FakeWorker[] = []

class FakeWorker {
  onmessage: ((event: MessageEvent<SqliteReply>) => void) | null = null
  onerror = null
  terminated = false
  db: Database | null = null
  constructor() {
    workers.push(this)
  }
  async postMessage(req: SqliteRequest) {
    if (req.type === 'cancel') return
    busy++
    let reply: SqliteReply
    try {
      reply = { id: req.id, ok: true, value: await this.handle(req) }
    } catch (error) {
      reply = { id: req.id, ok: false, error: (error as Error).message }
    }
    await gate
    busy--
    if (!this.terminated) this.onmessage?.({ data: reply } as MessageEvent<SqliteReply>)
  }
  handle(req: Exclude<SqliteRequest, { type: 'cancel' }>): unknown {
    switch (req.type) {
      case 'open': this.db = openDatabase(SQL, req.bytes); return true
      case 'info': return readInfo(this.db!)
      case 'schema': return introspect(this.db!)
      case 'count': return countRows(this.db!, req.table)
      case 'page': return readPage(this.db!, req)
      case 'exec': return runScript(this.db!, req.sql)
      case 'export': return this.db!.export()
      case 'analyze': return analyze(req.source, req.options)
      case 'import': return importTables(this.db!, req.jobs)
    }
  }
  terminate() {
    this.terminated = true
  }
}

let host: HTMLDivElement
let root: Root
let confirmSpy: ReturnType<typeof vi.fn>

/** Until the worker has been quiet for a few turns (a gated one stays busy, and is not waited for). */
const settle = async () => {
  for (let quiet = 0; quiet < 4; ) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 3)))
    quiet = busy === 0 || gate ? quiet + 1 : 0
  }
}
const button = (label: string) =>
  Array.from(host.querySelectorAll('button')).find((b) => {
    const copy = b.cloneNode(true) as HTMLElement
    copy.querySelectorAll('[aria-hidden], kbd').forEach((el) => el.remove())
    return b.getAttribute('aria-label') === label || copy.textContent?.trim() === label
  })
const click = async (label: string) => {
  const target = button(label)
  if (!target) throw new Error(`no button ${label}`)
  await act(async () => target.click())
  await settle()
}
const mount = async () => {
  root = createRoot(host)
  await act(async () => root.render(<StrictMode><SqliteTool /></StrictMode>))
  await settle()
}
const leave = () => act(async () => root.unmount())
const reloadPrompts = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

async function type(sql: string) {
  const editor = host.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, sql)
    editor.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const CREATE = "CREATE TABLE people (name TEXT); INSERT INTO people VALUES ('Asha'), ('Bina');"
async function openEdited(sql = CREATE) {
  await click('New empty database')
  await type(sql)
  await click('Run')
}

beforeEach(async () => {
  workers.length = 0
  gate = null
  busy = 0
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  confirmSpy = vi.fn(() => true)
  vi.stubGlobal('confirm', confirmSpy)
  host = document.createElement('div')
  document.body.append(host)
  await mount()
})

afterEach(async () => {
  // The database outlives the component; the next test starts without one.
  confirmSpy.mockReturnValue(true)
  if (button('Close import')) await click('Close import')
  if (button('Close database')) await click('Close database')
  await leave()
  host.remove()
  vi.unstubAllGlobals()
})

describe('leaving the tool with a database open', () => {
  it('keeps the database, its edits and the reload prompt', async () => {
    await openEdited()
    await leave()
    expect(workers).toHaveLength(1)
    expect(workers[0].terminated).toBe(false)
    expect(reloadPrompts()).toBe(true)

    await mount()
    expect(host.textContent).toContain('Edited — changes live only in this tab')
    await type('SELECT count(*) AS n FROM people')
    await click('Run')
    expect(host.querySelector('.sqlite-result td:last-child')?.textContent).toBe('2')
    expect(workers).toHaveLength(1)
  })

  it('records a statement that finishes while another tool is open', async () => {
    await click('New empty database')
    await type(CREATE)
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    await click('Run')
    await leave()
    expect(reloadPrompts()).toBe(false)
    finish()
    gate = null
    await settle()
    expect(reloadPrompts()).toBe(true)

    await mount()
    expect(host.querySelector('.sqlite-schema-name')?.textContent).toBe('people')
    expect(button('Run')?.disabled).toBe(false)
  })

  it('Close stops the worker, even mid-query, and lets go of everything', async () => {
    await openEdited()
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    await click('Run')
    await click('Close database')
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(workers[0].terminated).toBe(true)
    expect(reloadPrompts()).toBe(false)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    finish()
    gate = null
    await leave()
    await mount()
    expect(host.textContent).toContain('Open a SQLite database')
    await click('New empty database')
    expect(host.textContent).toContain('New in-memory database')
  })

  it('leaves no worker behind when nothing was opened', async () => {
    await act(async () => sendTo('sqlite', { name: 'a.csv', text: 'x\r\n1\r\n', type: 'text/csv' }))
    await leave()
    await mount()
    await click('Close import')
    expect(workers).toHaveLength(1)
    await leave()
    expect(workers[0].terminated).toBe(true)
    await mount()
  })
})

describe('a file handed over while a database is open', () => {
  const handOver = async (text = 'city\r\nPokhara\r\n') => {
    await leave()
    sendTo('sqlite', { name: 'cities.csv', text, type: 'text/csv; charset=utf-8; header=present' })
    await mount()
  }
  const target = (label: string) =>
    Array.from(host.querySelectorAll('label')).find((l) => l.textContent?.includes(label))!.querySelector('input')!

  it('is offered for the open database, next to what is there', async () => {
    await openEdited()
    await handOver()
    expect(target('the open database').checked).toBe(true)
    await click('Import table')
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(Array.from(host.querySelectorAll('.sqlite-schema-name')).map((el) => el.textContent).sort()).toEqual(['cities', 'people'])
    // and what was imported is what Browse shows
    expect(host.textContent).not.toContain('Pick a table')
    expect(host.textContent).toContain('Pokhara')
  })

  it('reads a waiting file again when Close stops the worker under it', async () => {
    await openEdited()
    await leave()
    sendTo('sqlite', { name: 'cities.csv', text: 'city\r\nPokhara\r\n', type: 'text/csv; header=present' })
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    await mount()
    await click('Close database')
    gate = null
    finish()
    await settle()
    expect(host.textContent).not.toContain('runner was closed')
    expect(button('Import table')?.disabled).toBe(false)
  })

  it('asks before a new database replaces unsaved edits', async () => {
    await openEdited()
    await handOver()
    await act(async () => target('a new empty in-memory database').click())
    confirmSpy.mockReturnValue(false)
    await click('Import table')
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.sqlite-schema-name')?.textContent).toBe('people')
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()

    confirmSpy.mockReturnValue(true)
    await click('Import table')
    expect(Array.from(host.querySelectorAll('.sqlite-schema-name')).map((el) => el.textContent)).toEqual(['cities'])
  })

  it('replaces the copy still waiting from last time', async () => {
    await handOver()
    await handOver('city\r\nPokhara\r\nIlam\r\n')
    expect(host.querySelectorAll('.sqlite-import-item')).toHaveLength(1)
    expect(host.querySelector('.sqlite-import-item')?.textContent).toContain('2 rows')
  })

  it('waits for an import that is still running', async () => {
    await handOver()
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    await click('Import table')
    await leave()
    sendTo('sqlite', { name: 'towns.csv', text: 'town\r\nDhulikhel\r\n', type: 'text/csv; header=present' })
    await mount()
    finish()
    gate = null
    await settle()
    expect(host.querySelector('.sqlite-schema-name')?.textContent).toBe('cities')
    expect(host.querySelectorAll('.sqlite-import-item')).toHaveLength(1)
    expect(host.querySelector('.sqlite-import-item')?.textContent).toContain('towns.csv')
  })
})

describe('an export that takes a while', () => {
  let saved: ReturnType<typeof vi.fn>
  beforeEach(() => {
    saved = vi.fn(() => 'blob:x')
    URL.createObjectURL = saved as unknown as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })
  /** Holds the worker's replies from here on; call the result to let them go. */
  const hold = () => {
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    return async () => {
      gate = null
      finish()
      await settle()
    }
  }

  it('cannot be cut short by Close, and says it is running', async () => {
    await openEdited()
    const release = hold()
    await click('Export .sqlite')
    await click('Close database')
    expect(workers[0].terminated).toBe(false)
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(button('Exporting…')?.disabled).toBe(true)
    expect(button('Close database')?.disabled).toBe(true)

    await release()
    expect(saved).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Saved database.sqlite')
    expect(button('Export .sqlite')?.disabled).toBe(false)
    expect(button('Close database')?.disabled).toBe(false)
  })

  it('is still running, and still guarded, after leaving the tool and coming back', async () => {
    await openEdited()
    const release = hold()
    await click('Export .sqlite')
    await leave()
    await mount()
    expect(button('Exporting…')?.disabled).toBe(true)
    expect(button('Close database')?.disabled).toBe(true)
    await leave()
    await release()
    expect(saved).toHaveBeenCalledTimes(1)
    expect(getSession().exporting).toBe(false)
    await mount()
    expect(button('Close database')?.disabled).toBe(false)
  })

  it('gives the buttons back when it fails', async () => {
    await openEdited()
    workers[0].db!.export = () => {
      throw new Error('out of memory')
    }
    await click('Export .sqlite')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('out of memory')
    expect(saved).not.toHaveBeenCalled()
    expect(button('Export .sqlite')?.disabled).toBe(false)
    expect(button('Close database')?.disabled).toBe(false)
  })

  it('gives the buttons back when it times out', async () => {
    await openEdited()
    const release = hold()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await act(async () => button('Export .sqlite')!.click())
      expect(button('Exporting…')).toBeDefined()
      gate = null
      await act(async () => vi.advanceTimersByTime(QUERY_TIMEOUT_MS))
    } finally {
      vi.useRealTimers()
    }
    await release()
    expect(workers[0].terminated).toBe(true)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Stopped after')
    expect(saved).not.toHaveBeenCalled()
    expect(button('Export .sqlite')?.disabled).toBe(false)
    expect(button('Close database')?.disabled).toBe(false)
  })

  it('finishes before another file replaces the database', async () => {
    await openEdited()
    const bytes = workers[0].db!.export()
    const release = hold()
    await click('Export .sqlite')
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = { name: 'other.db', type: '', arrayBuffer: async () => bytes.slice().buffer }
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    await release()
    expect(saved).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.sqlite-file strong')?.textContent).toBe('other.db')
    expect(button('Export .sqlite')?.disabled).toBe(false)
    expect(button('Close database')?.disabled).toBe(false)
  })
})

describe('exporting from Browse', () => {
  it('says that it covers this page, and how much of the table that is', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const writeText = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await openEdited(
      'CREATE TABLE many (n); WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 1234) INSERT INTO many SELECT n FROM c;',
    )
    await click('many')
    const bar = host.querySelector('.sqlite-pager [role="group"]')!
    expect(document.getElementById(bar.getAttribute('aria-labelledby')!)?.textContent).toBe('This page:')

    const toast = () => host.querySelector('[role="status"]')?.textContent
    const file = Array.from(bar.querySelectorAll('button')).find((b) => b.title === 'Download CSV')!
    await act(async () => file.click())
    expect(toast()).toBe('Saved 100 of 1,234 rows')
    await click('Copy CSV')
    expect(toast()).toBe('100 of 1,234 rows copied')
    expect(writeText.mock.calls[0][0].trim().split('\r\n')).toHaveLength(101)
  })
})
