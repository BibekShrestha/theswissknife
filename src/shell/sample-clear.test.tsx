// @vitest-environment jsdom
import { act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BinaryTool from '../tools/binary'
import CidrTool from '../tools/cidr'
import CodecTool from '../tools/codec'
import ConvertTool from '../tools/convert'
import CurlTool from '../tools/curl'
import DiffTool from '../tools/diff'
import HashTool from '../tools/hash'
import HtmlTableTool from '../tools/html-table'
import JsonTypesTool from '../tools/json-types'
import JwtTool from '../tools/jwt'
import SslTool from '../tools/ssl'
import UnicodeTool from '../tools/unicode'
import UuidTool from '../tools/uuid'
import { shortName } from './shortName'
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
  Element.prototype.scrollIntoView = () => undefined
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

/** Tools whose input outlives the visit, and what has to be pressed to reach it. */
const keepers: [slug: string, Tool: ComponentType, field: string, open?: string][] = [
  ...tools.map(([slug, Tool, field]) => [slug, Tool, field] as (typeof keepers)[number]),
  ['json-types', JsonTypesTool, 'JSON samples'],
  ['binary', BinaryTool, 'Bytes as hex or Base64'],
  ['uuid', UuidTool, 'IDs to inspect', 'Inspect'],
]

describe.each(keepers)('%s: an input that holds a secret', (_slug, Tool, label, tab) => {
  const visit = async () => {
    leave()
    await open(Tool)
    if (tab) await click(tab)
    return host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
  }

  it('is gone on the next visit, and no older input comes back for it', async () => {
    const first = (await visit()).value
    await type(await visit(), 'mine')
    expect((await visit()).value).toBe('mine')
    const secret = '{"password": "M4deup9"}'
    await type(await visit(), secret)
    const again = await visit()
    expect(again.value).toBe(first)
    expect(host.innerHTML).not.toContain('M4deup9')
  })

  it('is not what a built-in sample is taken for', async () => {
    await visit()
    for (const name of ['Sample', 'Protobuf', 'CBOR', 'MessagePack']) {
      const sample = [...host.querySelectorAll('button')].filter((b) => b.textContent === name).at(-1)
      if (!sample || sample.disabled) continue
      await act(async () => sample.click())
      const loaded = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!.value
      expect(loaded).not.toBe('')
      expect((await visit()).value).toBe(loaded)
    }
  })
})

/** Redact, CSV, Regex, Land and Nepal coordinates have this check in their own folders. */
const cleared: [slug: string, Tool: ComponentType, clear: string, field: string, open?: string][] = [
  ...tools.map(([slug, Tool, field, clear]) => [slug, Tool, clear, `textarea[aria-label="${field}"]`] as (typeof cleared)[number]),
  ['diff, the other side', DiffTool, 'Clear changed', 'textarea[aria-label="Changed text"]'],
  ['json-types', JsonTypesTool, 'Clear', 'textarea[aria-label="JSON samples"]'],
  ['binary', BinaryTool, 'Clear', 'textarea[aria-label="Bytes as hex or Base64"]'],
  ['uuid', UuidTool, 'Clear', 'textarea[aria-label="IDs to inspect"]', 'Inspect'],
  ['curl', CurlTool, 'Clear', 'textarea:not([readonly])'],
  ['jwt', JwtTool, 'Clear', '.jwt-token-edit'],
  ['ssl', SslTool, 'Clear', 'textarea[aria-label="Certificates, CSRs or keys"]'],
  ['cidr', CidrTool, 'Clear', '.cidr-panel textarea:not([readonly])', 'Summarise'],
]

it.each(cleared)('%s: Clear moves the focus to the emptied field', async (_slug, Tool, clear, selector, tab) => {
  await open(Tool)
  if (tab) await click(tab)
  const field = () => host.querySelector<HTMLTextAreaElement>(selector)!
  await type(field(), 'mine')
  button(clear)!.focus()
  await click(clear)
  expect(field().value).toBe('')
  expect(document.activeElement).toBe(field())
})

it.each([['hash', HashTool], ['binary', BinaryTool]] as const)('%s: so does Clear over an open file, which hid the field', async (_slug, Tool) => {
  await open(Tool)
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File([], `${'a long name '.repeat(6)}.bin`)
  file.arrayBuffer = async () => new Uint8Array([1, 2]).buffer
  Object.defineProperty(input, 'files', { value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(host.querySelector('textarea:not([readonly])[aria-label^="Text"], textarea[aria-label^="Bytes"]')).toBeNull()
  await click('Clear')
  expect(document.activeElement?.tagName).toBe('TEXTAREA')
  expect(toast()).toBe('Input cleared Undo')
})

it('shortens a long file name in the toast, never its start or extension', async () => {
  await open(DiffTool)
  await type(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Original text"]')!, 'mine')
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File([], `quarterly-${'x'.repeat(60)}-final.txt`)
  file.text = async () => 'theirs'
  Object.defineProperty(input, 'files', { value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(toast()).toBe('Opened quarterly-xxxxxxxxxxx…-final.txt Undo')
  expect(shortName('short.txt')).toBe('short.txt')
  expect(shortName(`${'ü'.repeat(28)}.txt`)).toBe(`${'ü'.repeat(28)}.txt`)
  expect([...shortName(`${'🙂'.repeat(40)}.txt`)]).toHaveLength(32)
})

it('codec: keeps no text that decodes to a secret, and no settings meant for it', async () => {
  const field = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Codec input"]')!
  await open(CodecTool)
  const sample = field().value
  await type(field(), 'password=M4deup9')
  await click('Use output as input and reverse direction')
  expect(atob(field().value)).toBe('password=M4deup9')
  leave()
  await open(CodecTool)
  expect(field().value).toBe(sample)
  expect(button('Encode')!.getAttribute('aria-pressed')).toBe('true')
})

it('binary: keeps no bytes that hold a secret', async () => {
  const field = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Bytes as hex or Base64"]')!
  await open(BinaryTool)
  const sample = field().value
  await type(field(), [...'token=M4deup9'].map((c) => c.charCodeAt(0).toString(16)).join(' '))
  leave()
  await open(BinaryTool)
  expect(field().value).toBe(sample)
})

it('hash: keeps no file that holds a secret', async () => {
  await open(HashTool)
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File([], 'id_ed25519')
  file.arrayBuffer = async () => new TextEncoder().encode('-----BEGIN OPENSSH PRIVATE KEY-----').buffer
  Object.defineProperty(input, 'files', { value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(host.textContent).toContain('id_ed25519')
  leave()
  await open(HashTool)
  expect(host.textContent).not.toContain('id_ed25519')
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
