// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts } from '../../shell/useDraft'
import { computeDiff } from './compute'
import DiffTool from './index'
import type { DiffReply, DiffRequest } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class FakeWorker {
  onmessage: ((event: MessageEvent<DiffReply>) => void) | null = null
  postMessage({ id, left, right, options }: DiffRequest) {
    this.onmessage?.({ data: { id, result: computeDiff(left, right, options), elapsedMs: 0 } } as MessageEvent<DiffReply>)
  }
  terminate() {}
}

let host: HTMLDivElement
let root: Root

beforeEach(async () => {
  clearDrafts()
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<DiffTool />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 250)) })
const field = (side: 'Original' | 'Changed') => host.querySelector<HTMLTextAreaElement>(`[aria-label="${side} text"]`)!
const names = () => [...host.querySelectorAll('.diff-pane header > span')].map((el) => el.getAttribute('title'))
const output = () => host.querySelector('.diff-output')!.textContent
const click = (name: string) => act(async () => {
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!.click()
})

async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function paste(el: HTMLTextAreaElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { getData: (kind: string) => (kind === 'text/plain' ? text : '') } })
  await act(async () => { el.dispatchEvent(event) })
  if (text) await type(el, el.value.slice(0, el.selectionStart) + text + el.value.slice(el.selectionEnd))
}

async function openFile(side: 0 | 1, name: string, text: string) {
  const input = host.querySelectorAll<HTMLInputElement>('input[type=file]')[side]
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, text: async () => text }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
}

it('takes the first paste on either side as a fresh start, and waits for the other text', async () => {
  await paste(field('Changed'), '') // an image on the clipboard: nothing to paste
  expect(field('Original').value).toContain('swiss-knife')
  await paste(field('Changed'), 'b\n')
  expect(field('Changed').value).toBe('b\n')
  expect(field('Original').value).toBe('')
  await settle()
  expect(output()).toContain('Now add the original text.')
  expect(host.querySelector('.diff-row')).toBeNull()

  await paste(field('Original'), 'a\n')
  expect(field('Changed').value).toBe('b\n')
  await settle()
  expect(output()).toContain('+1 −1 lines')
})

it('also clears the other sample when this side was emptied first, or the sides were swapped', async () => {
  await click('Clear original')
  await paste(field('Original'), 'a\n')
  expect(field('Changed').value).toBe('')
  await click('Sample')
  await click('Swap sides')
  await openFile(0, 'mine.txt', 'x\n')
  expect(field('Original').value).toBe('x\n')
  expect(field('Changed').value).toBe('')
  expect(names()).toEqual(['mine.txt', 'changed'])
})

it('can still compare with an empty side, for that pair only', async () => {
  await paste(field('Original'), 'a\n')
  await click('Compare with empty')
  await settle()
  expect(output()).toContain('+0 −1 lines')
  await type(field('Changed'), 'b\n')
  await click('Clear changed')
  await settle()
  expect(output()).toContain('Now add the changed text.')
  await click('Clear original')
  expect(output()).toContain('Paste or drop text on both sides')
  expect(output()).not.toContain('No differences')
})

it('Undo restores both sides and their names', async () => {
  await openFile(0, 'a.txt', 'a\n')
  await openFile(1, 'b.txt', 'b\n')
  await click('Sample')
  expect(names()).toEqual(['original', 'changed'])
  await click('Undo')
  expect([field('Original').value, field('Changed').value]).toEqual(['a\n', 'b\n'])
  expect(names()).toEqual(['a.txt', 'b.txt'])

  await click('Clear original')
  expect(names()).toEqual(['original', 'b.txt'])
  await click('Undo')
  expect(names()).toEqual(['a.txt', 'b.txt'])

  await openFile(1, 'c.txt', 'c\n')
  expect(host.querySelector('.shell-toast')!.textContent).toBe('Opened c.txt Undo')
  await click('Undo')
  expect(field('Changed').value).toBe('b\n')
  expect(names()).toEqual(['a.txt', 'b.txt'])

  await click('Clear changed')
  await click('Swap sides')
  expect(host.querySelector('.shell-toast')!.textContent).toBe('')
})

it('Undo goes back to comparing with empty', async () => {
  for (const reset of ['Clear original', 'Sample']) {
    await click('Sample')
    await paste(field('Original'), 'mine\n')
    await click('Compare with empty')
    await click(reset)
    await click('Undo')
    await settle()
    expect(output()).toContain('+0 −1 lines')
  }
})

it('compares an empty file as it is, on whichever side it ends up', async () => {
  await openFile(0, 'empty.txt', '')
  expect(output()).toContain('Now add the changed text.')
  await openFile(1, 'b.txt', 'b\n')
  await settle()
  expect(output()).toContain('+1 −0 lines')
  await click('Swap sides')
  await settle()
  expect(output()).toContain('+0 −1 lines')

  // opened over text: Clear and Undo bring the asking back
  await openFile(1, 'c.txt', 'c\n')
  await click('Clear changed')
  expect(output()).toContain('Now add the changed text.')
  await openFile(0, 'empty.txt', '')
  await click('Undo')
  await click('Clear original')
  expect(output()).toContain('Paste or drop text on both sides')

  await openFile(0, 'empty.txt', '')
  await openFile(1, 'empty2.txt', '')
  await settle()
  expect(output()).toContain('No differences')
})

it('says which text is missing in a live region that was there before', async () => {
  const status = host.querySelector('.diff-output [role=status]')!
  expect(status.textContent).toBe('')
  await paste(field('Original'), 'a\n')
  expect(host.querySelector('.diff-output [role=status]')).toBe(status)
  expect(status.textContent).toBe('Now add the changed text.')
  await click('Compare with empty')
  expect(status.textContent).toBe('')
  expect(status.isConnected).toBe(true)
})
