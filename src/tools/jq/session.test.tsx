/**
 * The session — filter, input, options — must never be lost: not to another
 * tool, an example, Clear, a file, someone's link, or a full localStorage.
 * @vitest-environment jsdom
 */
import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EXAMPLE, examples } from './examples'
import { encodeSharePayload, type AppState } from './persist'
import { defaultOptions } from './types'

vi.mock('./editor/FilterEditor', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea className="test-filter" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// the shared toolbar's theme hook reads prefers-color-scheme
window.matchMedia ??= ((media: string) => ({
  matches: false, media, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia

const KEY = 'jqplay.state.v1'
const ASIDE_KEY = 'jqplay.set-aside.v1'
const mine: AppState = {
  filter: '.mine',
  input: '{"mine": 42}',
  options: { ...defaultOptions, compact: true, namedArgs: [{ kind: 'arg', name: 'x', value: '1' }] },
  autoRun: false,
}
const shared: AppState = { filter: '.shared', input: '{"shared": 1}', options: defaultOptions, autoRun: false }

let Tool: ComponentType
let root: Root | null = null
let host: HTMLDivElement
let quota = Infinity

/** A page load: module state starts over, storage and the address stay. */
async function load(hash = location.hash) {
  await leave()
  history.replaceState(null, '', `/jq${hash}`)
  vi.resetModules()
  Tool = (await import('./index')).default
  await enter()
}

/** The tool mounting, as when coming back from another one. */
async function enter() {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(<Tool />))
  await wait(40)
}

async function leave() {
  if (!root) return
  await act(async () => root!.unmount())
  root = null
  host.remove()
}

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const autosave = () => wait(560)

const inputEl = () => host.querySelector<HTMLTextAreaElement>('.input-pane textarea')!
const filterEl = () => host.querySelector<HTMLTextAreaElement>('.filter-row textarea')!
const screen = () => ({ filter: filterEl().value, input: inputEl().value })
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as AppState | null
const setAside = () => JSON.parse(localStorage.getItem(ASIDE_KEY) ?? '[]') as AppState[]
const restoreButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Restore my input'))
const linkTo = async (state: AppState) => `#z=${await encodeSharePayload(state)}`

async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const click = (button: Element) => act(async () => (button as HTMLElement).click())
const clear = () => click(host.querySelector('.input-pane [aria-label="Clear"]')!)

async function pickExample(name: string) {
  const select = host.querySelector<HTMLSelectElement>('.examples-select')!
  await act(async () => {
    select.value = name
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function openFile(text: string) {
  const picker = host.querySelector<HTMLInputElement>('.input-pane input[type=file]')!
  Object.defineProperty(picker, 'files', { configurable: true, value: [{ text: async () => text }] })
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })))
}

beforeEach(() => {
  quota = Infinity
  const items = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    removeItem: (k: string) => void items.delete(k),
    setItem: (k: string, v: string) => {
      const others = [...items].reduce((n, [key, value]) => (key === k ? n : n + value.length), 0)
      if (others + v.length > quota) throw new DOMException('full', 'QuotaExceededError')
      items.set(k, v)
    },
  })
  vi.stubGlobal('Worker', class { postMessage() {} terminate() {} })
  // jsdom's Blob has no stream(), which share links are (de)compressed through
  vi.stubGlobal('Blob', class {
    parts: BlobPart[]
    constructor(parts: BlobPart[]) { this.parts = parts }
    stream() { return new Response(this.parts[0] as BodyInit).body }
  })
})

afterEach(async () => {
  await leave()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('cons-1: another tool and back', () => {
  it('shows the saved session, not the one from when the chunk loaded', async () => {
    await load('')
    await type(inputEl(), '{"mine": 42}')
    await autosave()
    await leave()
    await enter()
    expect(inputEl().value).toBe('{"mine": 42}')
    await autosave()
    expect(stored()!.input).toBe('{"mine": 42}')
  })

  it('keeps keystrokes made just before leaving', async () => {
    await load('')
    await type(inputEl(), '{"last": 1}')
    await leave()
    expect(stored()!.input).toBe('{"last": 1}')
    await enter()
    expect(inputEl().value).toBe('{"last": 1}')
  })

  it('saves them when the page itself goes away too', async () => {
    await load('')
    await type(inputEl(), '{"last": 2}')
    window.dispatchEvent(new Event('pagehide'))
    expect(stored()!.input).toBe('{"last": 2}')
  })
})

describe('jq-1: replacing your own session can be undone', () => {
  beforeEach(() => localStorage.setItem(KEY, JSON.stringify(mine)))

  const expectMineBack = async () => {
    await click(restoreButton()!)
    await autosave()
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(stored()).toEqual(mine)
  }

  it('after an example', async () => {
    await load('')
    expect(restoreButton()).toBeUndefined()
    await pickExample('Object → CSV')
    expect(inputEl().value).not.toBe(mine.input)
    await autosave()
    await expectMineBack()
    expect(restoreButton()).toBeUndefined()
  })

  it('after Clear, and after an example picked on top of that', async () => {
    await load('')
    await clear()
    expect(inputEl().value).toBe('')
    await pickExample('Object → CSV')
    await expectMineBack()
  })

  it('after opening a file, keeping the file reachable', async () => {
    await load('')
    await openFile('{"file": 1}')
    expect(inputEl().value).toBe('{"file": 1}')
    await expectMineBack()
    await click(restoreButton()!)
    expect(inputEl().value).toBe('{"file": 1}')
  })

  it('after Clear, a visit to another tool and an example', async () => {
    await load('')
    await clear()
    await leave()
    await enter()
    await pickExample('Object → CSV')
    await expectMineBack()
  })

  it('after an example was tweaked and another one picked', async () => {
    await load('')
    await pickExample('Object → CSV')
    await type(filterEl(), '.tweaked')
    await pickExample('Pick fields')
    await click(restoreButton()!)
    expect(filterEl().value).toBe('.tweaked')
    await click(restoreButton()!)
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
  })

  it('after a visit to another tool', async () => {
    await load('')
    await pickExample('Object → CSV')
    await leave()
    await enter()
    await expectMineBack()
  })

  it.each([
    ['an example', () => pickExample('Object → CSV')],
    ['Clear', () => clear()],
    ['a file', () => openFile('{"file": 1}')],
  ])('after %s and a reload', async (_, replaceIt) => {
    await load('')
    await replaceIt()
    await autosave()
    await load()
    expect(inputEl().value).not.toBe(mine.input)
    await expectMineBack()
  })

  it('after a reload, with keystrokes made just before Clear', async () => {
    await load('')
    await type(inputEl(), '{"last": 1}')
    await clear()
    await autosave()
    await load()
    await click(restoreButton()!)
    expect(inputEl().value).toBe('{"last": 1}')
  })

  it('after a reload, when another tab had saved an example over it', async () => {
    await load('')
    localStorage.setItem(KEY, JSON.stringify({ ...shared, filter: examples[1].filter, input: examples[1].input }))
    await clear()
    await autosave()
    await load()
    await expectMineBack()
  })

  it('sets aside only own work: no examples, cleared sessions or unedited links', async () => {
    await load('')
    for (const { name } of examples) {
      await pickExample(name)
      await clear()
    }
    await autosave()
    expect(setAside()).toEqual([mine])
    await load(await linkTo(shared))
    await pickExample('Object → CSV')
    await autosave()
    expect(setAside()).toEqual([mine])
  })

  it('brings back the input, not the cleared session it left, after a reload and an example', async () => {
    await load('')
    await clear()
    await autosave()
    await load()
    await pickExample('Object → CSV')
    await autosave()
    expect(setAside()).toEqual([mine])
    await expectMineBack()
  })

  it('keeps the last ten', async () => {
    await load('')
    for (let i = 0; i < 12; i++) await openFile(`{"file": ${i}}`)
    expect(setAside().map((s) => s.input)).toEqual(Array.from({ length: 10 }, (_, i) => `{"file": ${i + 1}}`))
  })

  it('lets older sessions go when the current one needs their room', async () => {
    const file = (name: string) => JSON.stringify(name.repeat(1000))
    quota = 4000
    await load('')
    await openFile(file('a'))
    await openFile(file('b'))
    await openFile(file('c'))
    await openFile(JSON.stringify('d'.repeat(1500)))
    await autosave()
    expect(stored()!.input).toBe(JSON.stringify('d'.repeat(1500)))
    expect(setAside().map((s) => s.input)).toEqual([file('c')])
  })

  it('saves the current session rather than the one it replaced when both do not fit', async () => {
    const file = (name: string) => JSON.stringify(name.repeat(3000))
    quota = 5000
    await load('')
    await openFile(file('a'))
    await autosave()
    await clear()
    await autosave()
    await load()
    await type(inputEl(), file('b'))
    await autosave()
    expect(host.textContent).not.toContain('too large to save')
    expect(restoreButton()).toBeDefined() // from memory, while the page is open
    await load()
    expect(inputEl().value).toBe(file('b'))
  })

  it('does not offer the cleared session once its input is back', async () => {
    await load('')
    await clear()
    await autosave()
    await load()
    await expectMineBack()
    expect(restoreButton()).toBeUndefined()
    expect(setAside()).toEqual([])
  })

  it('offers nothing when only a sample or an example was replaced', async () => {
    localStorage.removeItem(KEY)
    await load('')
    for (const { name } of examples) await pickExample(name)
    await clear()
    await openFile('{"file": 1}')
    expect(restoreButton()).toBeUndefined()
  })
})

describe('jq-2: a shared link leaves the saved session alone', () => {
  beforeEach(() => localStorage.setItem(KEY, JSON.stringify(mine)))

  it.each(['#z=', '#s='])('until it is edited (%s)', async (kind) => {
    await load(kind === '#z=' ? await linkTo(shared) : `#s=${btoa(JSON.stringify(shared)).replace(/=+$/, '')}`)
    expect(screen()).toEqual({ filter: shared.filter, input: shared.input })
    await autosave()
    expect(stored()).toEqual(mine)
    await load('')
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(restoreButton()).toBeUndefined()
  })

  it('brings the own session back in place, and out of the address bar', async () => {
    await load(await linkTo(shared))
    await click(restoreButton()!)
    await autosave()
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(location.hash).toBe('')
    expect(stored()).toEqual(mine)
  })

  it('once edited, saves the edits, reloads to them and still offers the own session', async () => {
    await load(await linkTo(shared))
    await type(filterEl(), '.shared | .edited')
    await autosave()
    expect(stored()!.filter).toBe('.shared | .edited')
    expect(location.hash).toBe('')

    await load()
    expect(filterEl().value).toBe('.shared | .edited')
    await click(restoreButton()!)
    await autosave()
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(stored()).toEqual(mine)

    // the edits were on disk before the click, so they still are after it
    await load()
    expect(filterEl().value).toBe(mine.filter)
    await click(restoreButton()!)
    expect(filterEl().value).toBe('.shared | .edited')
  })

  it('keeps it through a second edited link', async () => {
    await load(await linkTo(shared))
    await type(filterEl(), '.first')
    await autosave()
    await load(await linkTo({ ...shared, input: '{"second": 1}' }))
    await type(filterEl(), '.second')
    await autosave()
    await load()
    expect(filterEl().value).toBe('.second')
    await click(restoreButton()!)
    expect(filterEl().value).toBe('.first')
    await autosave()
    await load()
    await click(restoreButton()!)
    await click(restoreButton()!)
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
  })

  it('offers nothing to restore when the own session is back anyway', async () => {
    await load(await linkTo(shared))
    history.replaceState(null, '', '/uuid')
    await leave()
    await enter()
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(restoreButton()).toBeUndefined()
  })

  it('brings back what another tab saved since', async () => {
    await load(await linkTo(shared))
    const newer = { ...mine, input: '{"newer": 1}' }
    localStorage.setItem(KEY, JSON.stringify(newer))
    await click(restoreButton()!)
    await autosave()
    expect(inputEl().value).toBe(newer.input)
    expect(stored()!.input).toBe(newer.input)
  })

  it.each([
    ['picked an example', { ...shared, filter: examples[1].filter, input: examples[1].input }],
    ['cleared it', { ...mine, input: '' }],
  ])('brings back the own session after another tab %s', async (_, other) => {
    await load(await linkTo(shared))
    localStorage.setItem(KEY, JSON.stringify(other))
    await click(restoreButton()!)
    await autosave()
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
    expect(stored()).toEqual(mine)
  })

  it.each([false, true])('still offers the own session when another tab edited another link (edited here: %s)', async (edited) => {
    await load(await linkTo(shared))
    localStorage.setItem(KEY, JSON.stringify({ ...shared, filter: '.otherlink' }))
    if (edited) {
      await type(filterEl(), '.edited')
      await autosave()
    }
    await click(restoreButton()!)
    expect(filterEl().value).toBe('.otherlink')
    await click(restoreButton()!)
    expect(screen()).toEqual({ filter: mine.filter, input: mine.input })
  })

  it('sets the own session aside even when storage has no room for two copies', async () => {
    const big = { ...mine, input: JSON.stringify('x'.repeat(3000)) }
    localStorage.setItem(KEY, JSON.stringify(big))
    quota = 4500
    await load(await linkTo(shared))
    await type(filterEl(), '.edited')
    await autosave()
    await load()
    expect(filterEl().value).toBe('.edited')
    await click(restoreButton()!)
    expect(inputEl().value).toBe(big.input)
  })

  it('offers no restore when only the sample was there', async () => {
    localStorage.removeItem(KEY)
    await load(await linkTo(shared))
    expect(inputEl().value).toBe(shared.input)
    expect(restoreButton()).toBeUndefined()
  })
})

describe('jq-5: an input too large to save', () => {
  const large = JSON.stringify('x'.repeat(5000))
  beforeEach(() => {
    localStorage.setItem(KEY, JSON.stringify(mine))
    quota = 3000
  })

  it('says so, and a reload keeps the filter instead of an older session', async () => {
    await load('')
    await openFile(large)
    await type(filterEl(), 'length')
    await autosave()
    expect(host.textContent).toContain('Input too large to save')
    expect(stored()!.options).toEqual(mine.options)

    await load()
    expect(screen()).toEqual({ filter: 'length', input: '' })
    expect(host.textContent).toContain('Your last input was too large to save')
    // still said after the filter alone changes and is saved
    await type(filterEl(), 'keys')
    await autosave()
    await load()
    expect(host.textContent).toContain('Your last input was too large to save')
    await type(inputEl(), '1')
    expect(host.textContent).not.toContain('too large to save')
  })

  it('survives a visit to another tool', async () => {
    await load('')
    await openFile(large)
    await leave()
    await enter()
    expect(inputEl().value).toBe(large)
  })

  it.each([false, true])('is restored whole from a link opened again (link edited: %s)', async (edited) => {
    const link = await linkTo(shared)
    await load(link)
    history.replaceState(null, '', '/jq')
    await leave()
    await enter()
    await openFile(large)
    await autosave()
    await leave()
    history.replaceState(null, '', `/jq${link}`)
    await enter()
    expect(filterEl().value).toBe(shared.filter)
    if (edited) {
      await type(filterEl(), '.edited')
      await autosave()
    }
    await click(restoreButton()!)
    expect(screen()).toEqual({ filter: mine.filter, input: large })
    await autosave()
    // the copy that had lost its input is not offered as another session
    expect(setAside().filter((s) => s.filter === mine.filter)).toEqual([mine])
  })

  it('says when nothing can be saved', async () => {
    await load('')
    quota = 0
    await type(inputEl(), '1')
    await autosave()
    expect(host.textContent).toContain('Not saved: browser storage is full or blocked')
    expect(stored()).toBeNull()
  })
})

it('first visit shows the sample', async () => {
  await load('')
  expect(screen()).toEqual({ filter: DEFAULT_EXAMPLE.filter, input: DEFAULT_EXAMPLE.input })
})

describe('pasting into the input', () => {
  const paste = () => {
    inputEl().setSelectionRange(0, 0)
    act(() => { inputEl().dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })) })
    return inputEl().selectionEnd
  }

  it('replaces an untouched example, not JSON of your own', async () => {
    await load('')
    expect(inputEl().value).toBe(DEFAULT_EXAMPLE.input)
    expect(paste()).toBe(inputEl().value.length)
    await type(inputEl(), mine.input)
    expect(paste()).toBe(0)
  })
})
