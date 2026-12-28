/**
 * What Sample, Clear, a paste, an opened file and a visit to another tool do
 * to the document — with the real editor.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import { STORAGE_KEY } from './state/persist'

vi.mock('./render/runner', () => ({ createRenderRunner: () => ({ run: async () => null, dispose() {} }) }))
await import('./editor/MarkdownEditor')
const { default: MarkdownTool } = await import('./index')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
const mount = async () => {
  root = createRoot(host)
  await act(async () => root.render(<MarkdownTool />))
  await settle()
}
const editor = () => host.querySelector<HTMLElement>('.cm-content')!
const doc = () => [...host.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n')
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)
const press = async (name: string) => {
  await act(async () => button(name)!.click())
  await settle()
}
const paste = async (text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: (kind: string) => (kind === 'text/plain' ? text : '') } })
  await act(async () => { editor().dispatchEvent(event) })
}
const open = async (name: string, text: string) => {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, size: text.length, text: async () => text }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
}

beforeEach(async () => {
  clearDrafts()
  localStorage.clear()
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  host = document.createElement('div')
  document.body.append(host)
  await mount()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

it('pastes over the untouched sample, and into a document of your own', async () => {
  expect(button('Sample')!.disabled).toBe(true)
  await paste('# Mine')
  expect(doc()).toBe('# Mine')
  await paste('!')
  expect(doc()).toBe('# Mine!')
})

it('undoes Clear, Sample and an opened file, until the next edit', async () => {
  await press('Clear')
  expect(button('Undo')).toBeUndefined()
  await paste('# Mine')
  for (const replace of [() => press('Clear'), () => press('Sample'), () => open('a.md', 'one\r\ntwo')]) {
    await replace()
    expect(doc()).not.toBe('# Mine')
    await press('Undo')
    expect(doc()).toBe('# Mine')
  }
  await press('Clear')
  await paste('newer')
  expect(button('Undo')).toBeUndefined()
})

it('saves the last keystrokes when another tool is opened at once', async () => {
  await paste('# Mine')
  act(() => root.unmount())
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).doc).toBe('# Mine')
  await mount()
  expect(doc()).toBe('# Mine')
})

it('keeps a document storage has no room for, and never saves over another tab when idle', async () => {
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  await paste('# Too large')
  act(() => root.unmount())
  await mount()
  expect(doc()).toBe('# Too large')
  full.mockRestore()

  await paste('!')
  act(() => root.unmount())
  await mount()
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ doc: 'from another tab' }))
  act(() => root.unmount())
  await mount()
  expect(doc()).toBe('from another tab')
})

it('reports a change undone before React rendered the first one', async () => {
  const { EditorView } = await import('@codemirror/view')
  const view = EditorView.findFromDOM(editor())!
  const before = doc()
  await act(async () => {
    view.dispatch({ changes: { from: 0, insert: 'x' } })
    view.dispatch({ changes: { from: 0, to: 1 } })
  })
  expect(doc()).toBe(before)
})
