// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import HtmlTableTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(async () => {
  clearDrafts()
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<HtmlTableTool />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const source = () => host.querySelector<HTMLTextAreaElement>('[aria-label="HTML source"]')!
const output = () => host.querySelector<HTMLTextAreaElement>('[aria-label="Extracted output"]')?.value
const click = (name: string) => act(async () => {
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!.click()
})
const table = (cell: string) => `<table><tr><td>${cell}</td></tr></table>`

async function pasteTable(html: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { getData: (kind: string) => (kind === 'text/html' ? html : 'plain') } })
  await act(async () => { source().dispatchEvent(event) })
  expect(event.defaultPrevented).toBe(true)
}

it('shows the table that was just pasted, wherever it landed', async () => {
  await pasteTable(table('one') + table('two'))
  expect(output()).toBe('one')
  source().setSelectionRange(source().value.length, source().value.length)
  await pasteTable(table('three'))
  expect(source().value).toBe(table('one') + table('two') + table('three'))
  expect(output()).toBe('three')

  await click('Undo')
  expect(source().value).toBe(table('one') + table('two'))
  expect(output()).toBe('one')

  source().setSelectionRange(0, 0)
  await pasteTable(table('zero'))
  expect(output()).toBe('zero')
})

it('replaces the untouched sample with a copied table, with nothing to undo', async () => {
  await click('Sample')
  source().setSelectionRange(5, 5)
  await pasteTable(table('mine'))
  expect(source().value).toBe(table('mine'))
  expect(host.querySelector('.shell-toast button')).toBeNull()
})

it('offers Undo when a file replaces typed HTML', async () => {
  await pasteTable(table('mine'))
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'page.html', text: async () => table('file') }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(output()).toBe('file')
  expect(host.querySelector('.shell-toast')!.textContent).toBe('Opened page.html Undo')
  await click('Undo')
  expect(output()).toBe('mine')
})
