// @vitest-environment jsdom
/** Tools whose address holds their state: what links, Back and Forward do to newer work (real history). */
import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CidrTool from '../tools/cidr'
import CronTool from '../tools/cron'
import DatesTool from '../tools/dates'
import LandTool from '../tools/land'
import NepaliDateTool from '../tools/nepali-date'
import { clearDrafts } from './useDraft'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root | null = null

const leave = () => { act(() => root?.unmount()); root = null }
const show = (Tool: ComponentType) => {
  root = createRoot(host)
  act(() => root!.render(<Tool />))
}
/** Follow a link of the site: a new entry. */
const visit = (Tool: ComponentType | null, hash = '') => {
  leave()
  history.pushState(null, '', `/${Tool ? 'tool' : 'other'}${hash}`)
  if (Tool) show(Tool)
}
/** Both are asynchronous, and a changed fragment fires hashchange. */
const go = (n: number) => act(async () => {
  const moved = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
  history.go(n)
  await moved
  await new Promise((resolve) => setTimeout(resolve, 0))
})
const follow = (hash: string) => act(async () => {
  const moved = new Promise((resolve) => window.addEventListener('hashchange', resolve, { once: true }))
  location.hash = hash
  await moved
})

beforeEach(() => {
  clearDrafts()
  Element.prototype.scrollIntoView = () => undefined
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
  history.pushState(null, '', '/other')
})
afterEach(() => {
  leave()
  host.remove()
  history.pushState(null, '', '/')
  vi.unstubAllGlobals()
})

type Field = HTMLInputElement | HTMLTextAreaElement
const field = (selector: string) => host.querySelector<Field>(selector)!
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
const click = (name: string) => act(() => button(name)!.click())
const type = (selector: string, value: string) => act(() => {
  const el = field(selector)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
})
const toast = () => host.querySelector('.shell-toast')!.textContent

const list = (n: number) => Array.from({ length: n }, (_, i) => `10.${i >> 8}.${i & 255}.0/24`).join('\n')
const LONG = list(400) // over LIST_MAX: its address is only #t=summarise

describe.each<[name: string, Tool: ComponentType, selector: string, one: string, two: string, open?: string]>([
  ['cron', CronTool, '#cron-expr', '1 1 1 1 *', '2 2 2 2 *'],
  ['cidr', CidrTool, '.cidr-input', '10.1.1.1/24', '10.2.2.2/24'],
  ['cidr, a list too long for the address', CidrTool, '.cidr-panel textarea', '10.1.1.0/24', LONG, 'Summarise'],
  ['land', LandTool, '.land-body input', '1', '2'],
])('%s', (_name, Tool, selector, one, two, tab) => {
  const open = (hash?: string) => { visit(Tool, hash); if (tab && button(tab)!.getAttribute('aria-selected') === 'false') click(tab) }

  it('keeps the newer edits when Back or Forward reaches an older entry', async () => {
    open()
    type(selector, one)
    visit(null)
    open()
    expect(field(selector).value).toBe(one)
    type(selector, two)
    visit(null)
    leave()
    await go(-3)
    show(Tool)
    expect(field(selector).value).toBe(two)
    leave()
    await go(2)
    show(Tool)
    expect(field(selector).value).toBe(two)
    visit(Tool)
    expect(field(selector).value).toBe(two)
  })

  it('keeps them when Back moves within the open tool', async () => {
    open()
    type(selector, one)
    const link = location.hash
    await follow(link.replace(/1/g, '3'))
    expect(field(selector).value).toBe(one.replace(/1/g, '3'))
    type(selector, two)
    await go(-1)
    expect(field(selector).value).toBe(two)
    // the same link again is a new entry, and wins
    await follow(link)
    expect(field(selector).value).toBe(one)
  })
})

describe('cidr: a link over a list too long for the address', () => {
  const entries = '.cidr-panel textarea'

  it('offers the list back, also after Back', async () => {
    visit(CidrTool)
    click('Summarise')
    type(entries, LONG)
    expect(location.hash).toBe('#t=summarise')
    await follow('#t=summarise&l=10.0.0.0/8')
    expect(field(entries).value).toBe('10.0.0.0/8')
    expect(toast()).toBe('Link opened Undo')
    await go(-1)
    click('Undo')
    expect(field(entries).value).toBe(LONG)
    await go(1)
    expect(field(entries).value).toBe(LONG)
  })

  it('leaves it alone when the link is for another tab, or a short list is replaced', async () => {
    visit(CidrTool)
    click('Summarise')
    type(entries, LONG)
    await follow('#t=calc&q=10.9.9.9/8')
    expect([field('.cidr-input').value, toast()]).toEqual(['10.9.9.9/8', ''])
    click('Summarise')
    expect(field(entries).value).toBe(LONG)
    type(entries, '10.1.1.0/24')
    await follow('#t=summarise&l=10.0.0.0/8')
    expect(toast()).toBe('')
    await go(-1)
    expect(field(entries).value).toBe('10.1.1.0/24')
  })

  it('counts an edit of the long list, though the address stays the same', async () => {
    visit(CidrTool, '#t=summarise&l=10.1.1.0/24')
    type(entries, LONG)
    await follow('#t=summarise&by=nothing')
    type(entries, `${LONG}\n10.200.0.0/24`)
    await go(-1)
    expect(field(entries).value).toBe(`${LONG}\n10.200.0.0/24`)
  })
})

describe('a link changes only the fields it carries', () => {
  it('cron: the zone and the number of runs stay', async () => {
    visit(CronTool)
    const count = () => [...host.querySelectorAll('select')].find((s) => s.value === '25')
    const select = [...host.querySelectorAll('select')].find((s) => s.value === '10')!
    act(() => {
      select.value = '25'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await follow('#e=2%202%202%202%20*')
    expect(field('#cron-expr').value).toBe('2 2 2 2 *')
    expect(count()).toBeDefined()
  })

  it('land: the sketch and its lengths stay', async () => {
    visit(LandTool)
    click('Sketch a plot')
    const sides = () => [...host.querySelectorAll<HTMLInputElement>('.land-body input')]
    const target = sides()[0]
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(target, '51')
      target.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click('Ropani')
    type('.land-body input', '7')
    await follow('#m=terai&v=1_0_0')
    expect(field('.land-body input').value).toBe('1')
    await go(-1)
    expect(field('.land-body input').value).toBe('7')
    click('Sketch a plot')
    expect(sides()[0].value).toBe('51')
  })

  it('nepali date: the other tab stays', async () => {
    visit(NepaliDateTool, '#d=2079-03-03')
    click('Date math')
    const math = location.hash
    await follow('#d=2070-01-01')
    expect(host.textContent).toContain('2070')
    click('Date math')
    expect(location.hash).toBe(math)
    await follow('#t=math&n=7')
    expect(location.hash).toBe(math.replace('n=90', 'n=7'))
    click('Convert')
    expect(location.hash).toBe('#d=2070-01-01')
  })

  it('dates: the other tab stays', async () => {
    visit(DatesTool, '#zones=UTC,Asia/Kathmandu&at=2026-01-02T03:04Z')
    const zones = location.hash
    await follow('#d=2026-01-01')
    act(() => host.querySelector<HTMLButtonElement>('[role="tab"], .dates-tabs button')!.click())
    expect(location.hash).toBe(zones)
  })
})
