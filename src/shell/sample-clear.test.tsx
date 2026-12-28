// @vitest-environment jsdom
import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CodecTool from '../tools/codec'
import ConvertTool from '../tools/convert'
import DiffTool from '../tools/diff'
import HashTool from '../tools/hash'
import HtmlTableTool from '../tools/html-table'
import UnicodeTool from '../tools/unicode'
import { clearDrafts } from './useDraft'

/** "The same job works the same way in every tool" (AGENTS.md), for the tools that follow it. */
const tools: [slug: string, Tool: ComponentType, field: string, clear: string][] = [
  ['hash', HashTool, 'Text to hash', 'Clear'],
  ['codec', CodecTool, 'Codec input', 'Clear'],
  ['diff', DiffTool, 'Original text', 'Clear original'],
  ['convert', ConvertTool, 'Input document', 'Clear'],
  ['unicode', UnicodeTool, 'Text to inspect', 'Clear'],
  ['html-table', HtmlTableTool, 'HTML source', 'Clear'],
]

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root | null = null

const leave = () => { act(() => root?.unmount()); root = null }
const open = async (Tool: ComponentType) => {
  root = createRoot(host)
  await act(async () => root!.render(<Tool />))
}

beforeEach(() => {
  clearDrafts()
  vi.stubGlobal('Worker', class { postMessage() {} terminate() {} })
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  leave()
  host.remove()
  vi.unstubAllGlobals()
})

const button = (name: string) => [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
const click = (name: string) => act(async () => button(name)!.click())
const toast = () => host.querySelector('.shell-toast')!.textContent

async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** What a browser does: offer the event, then put the text over the selection. */
async function paste(el: HTMLTextAreaElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { getData: (kind: string) => (kind === 'text/plain' ? text : '') } })
  await act(async () => { el.dispatchEvent(event) })
  if (!event.defaultPrevented) await type(el, el.value.slice(0, el.selectionStart) + text + el.value.slice(el.selectionEnd))
}

describe.each(tools)('%s', (_slug, Tool, label, clear) => {
  const field = () => host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
  const openWithSample = async () => {
    await open(Tool)
    if (!field().value) await click('Sample')
    expect(field().value).not.toBe('')
    expect(button('Sample')!.disabled).toBe(true)
    expect(host.querySelector('#main-content')!.contains(button('Sample')!)).toBe(true)
  }

  it('replaces an untouched sample on paste, and nothing else', async () => {
    await openWithSample()
    const sample = field().value
    field().setSelectionRange(3, 3)
    await paste(field(), 'mine')
    expect(field().value).toBe('mine')
    expect(toast()).toBe('')

    await type(field(), `${sample}!`)
    field().setSelectionRange(0, 0)
    await paste(field(), 'mine')
    expect(field().value).toBe(`mine${sample}!`)
  })

  it('brings typed text back after Clear and after Sample', async () => {
    await open(Tool)
    await type(field(), 'mine')
    await click(clear)
    expect(field().value).toBe('')
    expect(toast()).toBe('Input cleared Undo')
    await click('Undo')
    expect(field().value).toBe('mine')

    await click('Sample')
    expect(field().value).not.toBe('mine')
    expect(toast()).toBe('Sample loaded Undo')
    await click('Undo')
    expect(field().value).toBe('mine')
  })

  it('drops the Undo as soon as the input is edited, and offers none for the sample', async () => {
    await open(Tool)
    await type(field(), 'mine')
    await click(clear)
    await type(field(), 'newer')
    expect(button('Undo')).toBeUndefined()
    await click(clear)
    await click('Sample')
    expect(button('Undo')).toBeUndefined()
    await click(clear)
    expect(field().value).toBe('')
    expect(button('Undo')).toBeUndefined()
  })

  it('keeps the input over a visit to another tool', async () => {
    await open(Tool)
    await type(field(), 'mine')
    leave()
    await open(Tool)
    expect(field().value).toBe('mine')
  })
})

describe.each([
  ['codec', CodecTool, 'Codec input', 'Use output as input and reverse direction'],
  ['convert', ConvertTool, 'Input document', 'Use output as input and swap formats'],
] as const)('%s: Swap', (_slug, Tool, label, swap) => {
  it('leaves an untouched sample untouched, also over a visit to another tool', async () => {
    const field = () => host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
    await open(Tool)
    const sample = field().value
    await click(swap)
    expect(field().value).not.toBe(sample)
    expect(toast()).toBe('')
    leave()
    await open(Tool)
    await click('Clear')
    expect(button('Undo')).toBeUndefined()
    await click('Sample')
    await click(swap)
    field().setSelectionRange(3, 3)
    await paste(field(), 'mine')
    expect(field().value).toBe('mine')
  })
})

it('convert: Undo after Swap brings back the text it was made from, and its formats', async () => {
  await open(ConvertTool)
  const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Input document"]')!
  const formats = () => [...host.querySelectorAll('select')].map((select) => select.value)
  await type(field, '# my comment\na: 1\n')
  await click('Use output as input and swap formats')
  expect(field.value).not.toContain('my comment')
  expect(formats()).toEqual(['json', 'yaml'])
  expect(toast()).toBe('Swapped Undo')
  await click('Undo')
  expect(field.value).toBe('# my comment\na: 1\n')
  expect(formats()).toEqual(['auto', 'json'])
})

it('convert: Auto-detect names the format it found', async () => {
  await open(ConvertTool)
  const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Input document"]')!
  const auto = () => host.querySelector('option')!.textContent
  expect(auto()).toBe('Auto: YAML')
  await type(field, 'a: [1\nb: 2')
  expect(auto()).toBe('Auto: YAML?')
  await type(field, '')
  expect(auto()).toBe('Auto-detect')
})
