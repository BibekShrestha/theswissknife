/**
 * What Sample, Clear, a paste and a visit to another tool do to the user's
 * pattern, subject and test cases — with the real editor.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import { evaluateJavascript } from './javascript'
import type { LabState } from './share'

const link = vi.hoisted(() => ({ state: null as unknown }))
// jsdom's Blob has no stream(), which links are (de)compressed through.
vi.mock('./share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./share')>()),
  decodeFragment: async (hash: string) => (hash ? (link.state as LabState) : null),
}))
vi.mock('./runner', () => ({
  createRegexRunner: () => ({ run: async (request: Parameters<typeof evaluateJavascript>[0]) => evaluateJavascript(request), dispose() {} }),
  createTestsRunner: () => ({ run: async () => ({ results: [], elapsedMs: 0, error: null }), dispose() {} }),
}))
await import('./editor/SubjectEditor')
const { default: RegexTool } = await import('./index')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)) })
/** `state` is what the browser hands back with an entry on Back. */
const mount = async (hash = '', state: unknown = null) => {
  history.replaceState(state, '', `/regex${hash}`)
  root = createRoot(host)
  await act(async () => root.render(<RegexTool />))
  await settle()
}
const reopen = async (hash = '', state: unknown = null) => {
  act(() => root.unmount())
  await mount(hash, state)
}
const pattern = () => host.querySelector<HTMLInputElement>('input[aria-label="Regex pattern"]')!
const editor = () => host.querySelector<HTMLElement>('.cm-content')!
const subject = () => [...host.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n')
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.endsWith(name) || b.getAttribute('aria-label') === name)
const press = async (name: string) => {
  await act(async () => button(name)!.click())
  await settle()
}
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(pattern(), value)
  pattern().dispatchEvent(new Event('input', { bubbles: true }))
})
const paste = async (target: HTMLElement, text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: (kind: string) => (kind === 'text/plain' ? text : '') } })
  await act(async () => { target.dispatchEvent(event) })
}

beforeEach(async () => {
  clearDrafts()
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  // jsdom measures nothing; CodeMirror only needs an answer.
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  host = document.createElement('div')
  document.body.append(host)
  await mount()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('pastes over the untouched sample, and into text of your own', async () => {
  await paste(editor(), 'my log')
  expect(subject()).toBe('my log')
  await paste(editor(), '!')
  expect(subject()).toBe('my log!')

  pattern().setSelectionRange(0, 0)
  await paste(pattern(), 'x')
  expect(pattern().selectionEnd).toBe(pattern().value.length)
  await type('mine')
  pattern().setSelectionRange(0, 0)
  await paste(pattern(), 'x')
  expect(pattern().selectionEnd).toBe(0)
})

it('brings the pattern, subject and cases back after Sample', async () => {
  expect(button('Sample')!.disabled).toBe(true)
  await type('mine')
  await paste(editor(), 'my log')
  await press('Tests')
  await press('Add case')
  await press('Sample')
  expect(pattern().value).toContain('?<word>')
  expect(host.querySelectorAll('.regex-case')).toHaveLength(0)
  await press('Undo')
  expect(pattern().value).toBe('mine')
  expect(subject()).toBe('my log')
  expect(host.querySelectorAll('.regex-case')).toHaveLength(1)
})

it('undoes Clear until the next edit, and offers nothing for the sample', async () => {
  await press('Clear subject')
  expect(button('Undo')).toBeUndefined()
  await paste(editor(), 'my log')
  await press('Clear subject')
  expect(host.querySelector('.shell-toast')!.textContent).toContain('Subject cleared')
  await press('Undo')
  expect(subject()).toBe('my log')
  await press('Clear subject')
  await paste(editor(), 'newer')
  expect(button('Undo')).toBeUndefined()
  expect(subject()).toBe('newer')
})

it('keeps everything for the next visit, and a link wins, with a way back', async () => {
  await type('mine')
  await paste(editor(), 'my log')
  await press('Tests')
  await press('Add case')
  await reopen()
  expect(pattern().value).toBe('mine')
  expect(subject()).toBe('my log')
  await press('Add case') // ids stay unique
  expect(host.querySelectorAll('.regex-case')).toHaveLength(2)

  link.state = { pattern: 'shared', flags: 'g', operation: 'match', replacement: '' }
  await reopen('#r=x')
  expect(pattern().value).toBe('shared')
  await press('Undo')
  expect(pattern().value).toBe('mine')
  expect(host.querySelectorAll('.regex-case')).toHaveLength(2)
  expect(location.hash).toBe('')
})

it('keeps edits to a link when Back returns to it, and takes the link opened anew', async () => {
  link.state = { pattern: 'shared', flags: 'g', operation: 'match', replacement: '', subject: 'a\r\nb' }
  await reopen('#r=x')
  expect(subject()).toBe('a\nb')
  const { state } = history
  await reopen('#r=x', state)
  expect(host.querySelector('.shell-toast')!.textContent).toBe('') // nothing new to say
  await type('mine')
  await reopen('#r=x', state)
  expect(pattern().value).toBe('mine')
  await reopen('#r=x')
  expect(pattern().value).toBe('shared')

  // Unedited, so Back may show the link before it.
  link.state = { pattern: 'older', flags: '', operation: 'match', replacement: '' }
  await reopen('#r=y', state)
  expect(pattern().value).toBe('older')
  // After a reload there are no edits to protect.
  clearDrafts()
  await reopen('#r=y', state)
  expect(pattern().value).toBe('older')
})

it('reports a change undone before React rendered the first one', async () => {
  const { EditorView } = await import('@codemirror/view')
  const view = EditorView.findFromDOM(editor())!
  const before = subject()
  await act(async () => {
    view.dispatch({ changes: { from: 0, insert: 'x' } })
    view.dispatch({ changes: { from: 0, to: 1 } })
  })
  expect(subject()).toBe(before)
})

it('keeps the focus after Clear', async () => {
  await press('Clear subject')
  expect(document.activeElement).toBe(editor())
  await press('Tests')
  await press('Add case')
  await press('Clear all')
  expect(document.activeElement).toBe(button('Add case'))
})

it('opens Output for Replace, and drops the sample replacement once its group is gone', async () => {
  const choose = (value: string) => act(async () => {
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Operation"]')!
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const replacement = () => host.querySelector<HTMLInputElement>('.regex-replacement-row input')!.value
  await choose('replace')
  expect(replacement()).toBe('[$<word>]')
  expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain('Output')
  await choose('match')
  await type('\\d+')
  await choose('replace')
  expect(replacement()).toBe('')
})

it('keeps no pattern that holds a secret, nor the subject typed for it', async () => {
  const sample = [pattern().value, subject()]
  await type('Bearer m4deupm4deup')
  await reopen()
  expect([pattern().value, subject()]).toEqual(sample)
  await type('token=(\\w+)') // looks for one, holds none
  await reopen()
  expect(pattern().value).toBe('token=(\\w+)')
})
