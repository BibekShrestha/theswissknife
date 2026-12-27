// @vitest-environment jsdom
import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts } from './useDraft'

/**
 * "The same job works the same way in every tool" (AGENTS.md), for the data
 * tools: pasting over a sample, Sample / Clear / examples with Undo, and
 * input that outlives a visit to another tool.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
window.matchMedia ??= ((media: string) => ({
  matches: false, media, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia
Element.prototype.scrollIntoView ??= () => {}
// The results come from workers, which jsdom lacks; these tests are about the inputs.
vi.stubGlobal('Worker', class { postMessage() {} terminate() {} addEventListener() {} })

type Field = HTMLInputElement | HTMLTextAreaElement
let host: HTMLDivElement
let root: Root | null = null

beforeEach(() => {
  clearDrafts()
  history.replaceState(null, '', '/tool')
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(async () => {
  await leave()
  host.remove()
})

async function open(load: () => Promise<{ default: ComponentType }>) {
  const { default: Tool } = await load()
  root = createRoot(host)
  await act(async () => root!.render(<Tool />))
}
async function leave() {
  await act(async () => root?.unmount())
  root = null
  history.replaceState(null, '', '/tool') // what the router does on the way out
}

const field = (selector: string) => host.querySelector<Field>(selector)!
const button = (name: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => !b.closest('[hidden]') && (b.getAttribute('aria-label') ?? b.textContent!.trim()) === name)
  if (!found) throw new Error(`no button ${name}`)
  return found
}
const click = (name: string) => act(async () => button(name).click())
const toast = () => host.querySelector('.shell-toast')!.textContent
const setValue = (el: Field, value: string) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const type = (selector: string, value: string) => act(async () => setValue(field(selector), value))
/** What a browser does: the event first, then the text over whatever is selected. */
const paste = (selector: string, text: string) => act(async () => {
  const el = field(selector)
  el.setSelectionRange(el.value.length, el.value.length)
  el.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }))
  setValue(el, el.value.slice(0, el.selectionStart!) + text + el.value.slice(el.selectionEnd!))
})

const tools = {
  'json-types': { load: () => import('../tools/json-types'), input: '[aria-label="JSON samples"]', mine: '{"a":1}', sample: 'Sample', clears: true, kept: true },
  binary: { load: () => import('../tools/binary'), input: '[aria-label="Bytes as hex or Base64"]', mine: '08 96 01', sample: 'CBOR', clears: true, kept: true },
  curl: { load: () => import('../tools/curl'), input: '[aria-label="curl command"]', mine: "curl https://example.com -H 'authorization: Bearer abc'", sample: 'Sample', clears: true, kept: false },
  jwt: { load: () => import('../tools/jwt'), input: '[aria-label="Encoded token"]', mine: 'eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.AAAA', sample: 'Sample', clears: true, kept: false },
  cron: { load: () => import('../tools/cron'), input: '#cron-expr', mine: '5 4 * * *', sample: '30 2 * * *', clears: false, kept: true },
  cidr: { load: () => import('../tools/cidr'), input: '.cidr-input', mine: '172.16.5.9/20', sample: '2001:db8::1/64', clears: false, kept: true },
}

describe.each(Object.entries(tools))('%s', (_, { load, input, mine, sample, clears, kept }) => {
  it('replaces the untouched sample on paste, but not edited text', async () => {
    await open(load)
    expect(field(input).value).not.toBe('')
    await paste(input, mine)
    expect(field(input).value).toBe(mine)
    await paste(input, ' ')
    expect(field(input).value).toBe(`${mine} `)
  })

  it.each(clears ? [sample, 'Clear'] : [sample])('brings back what %s replaced, until the next edit', async (name) => {
    await open(load)
    await type(input, mine)
    await click(name)
    expect(field(input).value).not.toBe(mine)
    expect(toast()).toMatch(name === 'Clear' ? /^Input cleared/ : /loaded/)
    await click('Undo')
    expect(field(input).value).toBe(mine)
    expect(toast()).toBe('')

    await click(name)
    await type(input, 'newer')
    expect(toast()).toBe('')
  })

  it('offers no Undo over the sample itself', async () => {
    await open(load)
    await click(clears ? 'Clear' : sample)
    expect(toast()).toBe('')
  })

  it(kept ? 'keeps the input while another tool is open' : 'forgets the input on leaving', async () => {
    await open(load)
    const first = field(input).value
    await type(input, mine)
    await leave()
    await open(load)
    expect(field(input).value).toBe(kept ? mine : first)
  })
})

const pickFile = (file: File) => act(async () => {
  const picker = host.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(picker, 'files', { configurable: true, value: [file] })
  picker.dispatchEvent(new Event('change', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})

describe('files', () => {
  it('json-types: Undo brings back the text a file replaced', async () => {
    const { load, input, mine } = tools['json-types']
    await open(load)
    await type(input, mine)
    await pickFile(new File(['{"file":true}'], 'a.json'))
    expect(field(input).value).toBe('{"file":true}')
    expect(toast()).toMatch(/^Read a\.json/)
    await click('Undo')
    expect(field(input).value).toBe(mine)
  })

  it('binary: Undo of a sample brings back the file, the text under it and the format; leaving keeps them', async () => {
    const { load, input, mine } = tools.binary
    await open(load)
    await type(input, mine)
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Format"] button:nth-child(3)')!.click())
    await pickFile(new File([new Uint8Array([8, 1])], 'a.bin'))
    await click('CBOR')
    expect(host.textContent).not.toContain('a.bin')
    await click('Undo')
    expect(host.querySelector('.bin-file')!.textContent).toContain('a.bin')
    await leave()
    await open(load)
    expect(host.querySelector('.bin-file')!.textContent).toContain('a.bin')
    expect(host.querySelector('[aria-label="Format"] [aria-pressed=true]')!.textContent).toBe('CBOR')
    await click('Back to text')
    expect(field(input).value).toBe(mine)
  })
})

describe('links and the address', () => {
  it('cron: a link beats the draft, and a bare /cron writes the draft back to the address', async () => {
    const { load, input, mine } = tools.cron
    await open(load)
    await type(input, mine)
    await leave()
    await open(load)
    expect(location.hash).toBe(`#e=${encodeURIComponent(mine)}`)
    await leave()
    history.replaceState(null, '', '/tool#e=1%202%20*%20*%20*')
    await open(load)
    expect(field(input).value).toBe('1 2 * * *')
  })

  it('cidr: a link sets its own tab and leaves the others as they were', async () => {
    const { load, input, mine } = tools.cidr
    await open(load)
    await type(input, mine)
    await leave()
    history.replaceState(null, '', '/tool#t=range&r=10.0.0.0/9')
    await open(load)
    expect(field(input).value).toBe('10.0.0.0/9')
    await click('Calculator')
    expect(field(input).value).toBe(mine)
    expect(location.hash).toBe(`#t=calc&q=${mine}`)
  })

  it('cidr: the Summarise list has Sample and Clear', async () => {
    await open(tools.cidr.load)
    await click('Summarise')
    expect(button('Sample').disabled).toBe(true)
    await type('.cidr-pane textarea', '10.0.0.0/8')
    await click('Clear')
    expect(field('.cidr-pane textarea').value).toBe('')
    await click('Undo')
    expect(field('.cidr-pane textarea').value).toBe('10.0.0.0/8')
  })
})

describe('time', () => {
  const load = () => import('../tools/time')
  const stamp = '.time-timestamp-row input'
  const iso = '.time-inputs label:nth-child(2) input'
  afterEach(() => vi.useRealTimers())

  it('undoes Use now, with every field and the unit', async () => {
    await open(load)
    await paste(stamp, '1700000000')
    expect(field(stamp).value).toBe('1700000000')
    expect(field(iso).value).toBe('2023-11-14T22:13:20.000Z')
    await click('Use now')
    expect(field('select').value).toBe('ms')
    await click('Undo')
    expect(field(stamp).value).toBe('1700000000')
    expect(field(iso).value).toBe('2023-11-14T22:13:20.000Z')
    expect(field('select').value).toBe('auto')
  })

  it('keeps an entered time, but opens on the current one when nothing was entered', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_700_000_000_000 })
    await open(load)
    await leave()
    vi.setSystemTime(1_800_000_000_000)
    await open(load)
    expect(field(stamp).value).toBe('1800000000')
    await type(iso, '2020-01-01T00:00:00Z')
    await leave()
    vi.setSystemTime(1_900_000_000_000)
    await open(load)
    expect(field(stamp).value).toBe('1577836800')
  })

  const pickUnit = (unit: string) => act(async () => {
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Timestamp unit"]')!
    select.value = unit
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })

  it('still counts the clock value as a sample after the unit is chosen', async () => {
    await open(load)
    await pickUnit('ms')
    await click('Use now')
    expect(toast()).toBe('')
    await pickUnit('ms')
    await paste(stamp, '1700000000000')
    expect(field(stamp).value).toBe('1700000000000')
    expect(field(iso).value).toBe('2023-11-14T22:13:20.000Z')
    await pickUnit('us')
    await paste(stamp, '0')
    expect(field(stamp).value).toBe('17000000000000')
  })

  it.each([['ms', '1800000000000'], ['s', '1800000000'], ['us', '1800000000000000'], ['ns', '1800000000000000000']])('reads the clock again on coming back, in %s', async (unit, now) => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_700_000_000_000 })
    await open(load)
    await click('Use now')
    await pickUnit(unit)
    await leave()
    vi.setSystemTime(1_800_000_000_000)
    await open(load)
    expect(field('select').value).toBe(unit)
    expect(field(stamp).value).toBe(now)
    expect(field(iso).value).toBe('2027-01-15T08:00:00.000Z')
  })
})

describe('uuid', () => {
  const load = () => import('../tools/uuid')
  const input = '[aria-label="IDs to inspect"]'
  const ids = () => field('[aria-label="Generated IDs"]').value

  it('keeps the generated IDs across its tabs, and the inspected ones across tools', async () => {
    await open(load)
    await click('UUID v4')
    const generated = ids()
    await click('Inspect')
    await paste(input, 'my-id')
    expect(field(input).value).toBe('my-id')
    await click('Generate')
    expect(ids()).toBe(generated)
    await leave()
    await open(load)
    expect(ids()).not.toBe(generated)
    expect(button('UUID v4').getAttribute('aria-pressed')).toBe('true')
    expect(ids().split('\n').every((id) => id[14] === '4')).toBe(true)
    expect(field(input).value).toBe('my-id')
  })

  it('undoes Sample and Clear', async () => {
    await open(load)
    await click('Inspect')
    for (const name of ['Clear', 'Sample']) {
      await type(input, 'my-id')
      await click(name)
      await click('Undo')
      expect(field(input).value).toBe('my-id')
    }
  })
})
