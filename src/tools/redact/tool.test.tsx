/**
 * The redactor rendered in a DOM, with a stand-in Worker that runs the real
 * matcher — or hangs, like a pattern stuck backtracking.
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findRanges } from './lib/redact'
import type { MatchRequest, MatchWorkerMessage } from './lib/runner'
import RedactTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HANGS = '(a+)+$'
const workers: FakeWorker[] = []

class FakeWorker {
  onmessage: ((event: MessageEvent<MatchWorkerMessage>) => void) | null = null
  terminated = false
  constructor() {
    workers.push(this)
  }
  postMessage(req: MatchRequest) {
    const send = (data: MatchWorkerMessage) => queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<MatchWorkerMessage>))
    const hang = req.targets.findIndex((t) => t.value === HANGS)
    if (hang >= 0) {
      for (let i = 0; i <= hang; i++) send({ type: 'progress', id: req.id, index: i })
      return
    }
    send({ type: 'result', id: req.id, report: findRanges(req.text, req.targets, { caseSensitive: req.caseSensitive }) })
  }
  terminate() {
    this.terminated = true
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  workers.length = 0
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  history.replaceState(null, '', '/redact')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const $ = <T extends Element>(selector: string) => host.querySelector<T>(selector)!
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!
const settle = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
})

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function pickTerm(value: string, regex = false) {
  const input = $<HTMLInputElement>('input[aria-label="Text or pattern to redact"]')
  type(input, value)
  const box = $<HTMLInputElement>('.redact-add input[type="checkbox"]')
  if (box.checked !== regex) act(() => box.click())
  act(() => button('Add').click())
  await settle()
}

async function setup(text: string) {
  act(() => root.render(<RedactTool />))
  await settle()
  type($<HTMLTextAreaElement>('textarea[aria-label="Source text"]'), text)
  act(() => button('Only what I pick').click())
  await settle()
}

const output = () => $<HTMLTextAreaElement>('textarea[aria-label="Redacted text"]').value

describe('redact tool', () => {
  it('matches in the worker and masks what was picked', async () => {
    await setup('Acme Corp owes 812')
    await pickTerm('Acme Corp')
    expect(output()).toBe('████ ████ owes 812')
    expect(host.textContent).toContain('8 of 18 chars hidden')
  })

  it('never shows or copies unchanged text as redacted', async () => {
    const pane = () => $<HTMLTextAreaElement>('textarea[aria-label="Redacted text"]')
    await setup('user maya token abc123')
    expect(output()).toBe('')
    expect(pane().placeholder).toContain('Nothing is hidden yet')
    expect(button('Copy redacted text').disabled).toBe(true)

    // a pick that matches nothing hides nothing either
    await pickTerm('nobody')
    expect(output()).toBe('')
    expect(pane().placeholder).toContain('none of your picks match')
    expect(button('Copy redacted text').disabled).toBe(true)

    await pickTerm('maya')
    expect(output()).toBe('user ████ token abc123')
    expect(button('Copy redacted text').disabled).toBe(false)
  })

  it('says so when the picks match only what Spaces keeps', async () => {
    const note = () => $<HTMLTextAreaElement>('textarea[aria-label="Redacted text"]').placeholder
    await setup('John Smith\nKathmandu')
    await pickTerm('\\s+', true)
    expect(output()).toBe('')
    expect(note()).toContain('your picks match only spaces or line breaks')
    expect(note()).not.toContain('none of your picks')
    act(() => button('Redact spaces').click())
    expect(output()).toBe('John█Smith\nKathmandu')
  })

  it('treats masking a character with itself as nothing hidden', async () => {
    await setup('a █ b')
    await pickTerm('█')
    expect(output()).toBe('')
    expect(host.textContent).toContain('0 of 5 chars hidden')
    expect(button('Copy redacted text').disabled).toBe(true)
  })

  it('stops a pattern that backtracks forever and says which one (RDX-2)', async () => {
    vi.useFakeTimers()
    await setup('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!')
    await pickTerm(HANGS, true)
    expect(output()).toBe('')
    expect(button('Copy redacted text').disabled).toBe(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    const alert = $('[role="alert"]')
    expect(alert.textContent).toContain(HANGS)
    expect(alert.textContent).toContain('was stopped')
    expect(workers[0].terminated).toBe(true)
    expect(host.textContent).toContain('too slow')
    expect(button('Copy redacted text').disabled).toBe(true)
  })

  it('keeps hand-picked terms when the share dialog applies JSON without them (RDX-1)', async () => {
    await setup('Acme Corp owes 812 to Acme Corp')
    await pickTerm('Acme Corp')
    await pickTerm('\\d+', true)
    expect(output()).toBe('████ ████ owes ███ to ████ ████')

    const opener = button('Share this scheme')
    opener.focus()
    act(() => opener.click())
    await settle()
    const dialog = $('[role="dialog"]')
    expect(dialog.contains(document.activeElement)).toBe(true)

    // the editor shows the scheme without the literal; apply it as it stands
    const json = $<HTMLTextAreaElement>('textarea[aria-label="Scheme as JSON"]')
    expect(json.value).not.toContain('Acme')
    expect(host.textContent).toContain('Applying keeps the 1 term you picked by hand')
    act(() => button('Apply JSON').click())
    await settle()

    expect($('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener) // focus comes back
    expect(output()).toBe('████ ████ owes ███ to ████ ████')
  })

  it('traps focus in the share dialog and closes it on Escape (A11Y-1)', async () => {
    await setup('x')
    const opener = button('Share this scheme')
    opener.focus()
    act(() => opener.click())
    await settle()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close')
    const key = (init: KeyboardEventInit) => act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
    })
    key({ key: 'Tab', shiftKey: true })
    expect(document.activeElement?.textContent).toBe('Apply JSON')
    key({ key: 'Tab' })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close')
    key({ key: 'Escape' })
    expect($('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

describe('sample, clear and undo', () => {
  const source = () => $<HTMLTextAreaElement>('textarea[aria-label="Source text"]')
  const press = (name: string) => act(() => button(name).click())

  it('undoes Sample and Clear, until the text is edited', async () => {
    await setup('mine')
    press('Sample')
    expect(source().value).toContain('Incident 4821')
    expect(button('Sample').disabled).toBe(true)
    press('Undo')
    expect(source().value).toBe('mine')
    press('Clear source')
    expect($('.shell-toast').textContent).toContain('Source cleared')
    type(source(), 'newer')
    expect(button('Undo')).toBeUndefined()
  })

  it('offers no Undo for an untouched sample', async () => {
    await setup('')
    press('Sample')
    press('Clear source')
    expect(button('Undo')).toBeUndefined()
  })

  it('brings back the words and patterns after Clear all', async () => {
    await setup('Acme Corp owes 812')
    await pickTerm('Acme')
    press('Clear all')
    press('Undo')
    await settle()
    expect(output()).toBe('████ Corp owes 812')
    press('Clear all')
    await pickTerm('Corp')
    expect(button('Undo')).toBeUndefined()
  })

  it('moves the focus to the emptied field after Clear', async () => {
    await setup('Acme Corp owes 812')
    await pickTerm('Acme')
    press('Clear all')
    expect(document.activeElement).toBe($('input[aria-label="Text or pattern to redact"]'))
    press('Clear source')
    expect(document.activeElement).toBe(source())
  })

  it('lets a paste replace the untouched sample, not your own text', async () => {
    await setup('mine')
    const paste = () => {
      source().setSelectionRange(0, 0)
      act(() => { source().dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })) })
      return source().selectionEnd
    }
    expect(paste()).toBe(0)
    press('Sample')
    expect(paste()).toBe(source().value.length)
  })

  it('never keeps the text for the next visit', async () => {
    await setup('secret')
    act(() => root.unmount())
    root = createRoot(host)
    act(() => root.render(<RedactTool />))
    await settle()
    expect(source().value).toBe('')
  })
})
