/**
 * A finished result is offered only for the file and options it was made
 * from. The real screens run in a DOM with the worker and pdf.js faked.
 * @vitest-environment jsdom
 */
import { act, createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PdfPreviewModal } from './components/PdfPreviewModal'
import { PdfInputError } from './lib/errors'
import { CompressPdf } from './tools/CompressPdf'
import { PageNumbers } from './tools/PageNumbers'
import { PdfToImage } from './tools/PdfToImage'
import { PdfToText } from './tools/PdfToText'
import { ProtectPdf } from './tools/ProtectPdf'
import { RemoveMetadata } from './tools/RemoveMetadata'
import { UnlockPdf } from './tools/UnlockPdf'
import { Watermark } from './tools/Watermark'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}
/** Every job, page render included, waits here until the test settles it. */
const pending = vi.hoisted(() => [] as Pending[])
const wait = vi.hoisted(() => () => new Promise<unknown>((resolve, reject) => pending.push({ resolve, reject })))

vi.mock('./runner', () => ({ runPdfJob: wait, closePdfRunner() {} }))
vi.mock('./lib/pdfjs', () => ({ getPdfJs: async () => ({ getDocument: () => ({ promise: Promise.resolve(fakeDoc()), destroy: async () => {} }) }) }))
// thumbnails draw through pdf.js too; only PDF to Image's own renders are of interest
vi.mock('./components/PageThumb', () => ({ PageThumb: () => null }))
vi.mock('./ops/read', async (original) => ({
  ...(await original<typeof import('./ops/read')>()),
  extractText: wait,
  openPdf: async () => ({ doc: fakeDoc(), close: async () => {} }),
}))

const canvases: { canvas: HTMLCanvasElement; width: number; height: number }[] = []

/** Two A4 pages. */
function fakeDoc() {
  return {
    numPages: 2,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
      render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
        canvases.push({ canvas, width: canvas.width, height: canvas.height })
        return { promise: wait(), cancel() {} }
      },
      cleanup() {},
    }),
  }
}

let root: Root
let host: HTMLDivElement

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
const mount = (tool: ComponentType) => act(async () => root.render(createElement(tool)))
const run = async () => {
  await act(async () => host.querySelector<HTMLButtonElement>('.pdf-action-btn')!.click())
  await settle()
}
const offered = () => host.querySelector('.pdf-processed, .pdf-file-info, .pdf-meta-verdict, .pdf-notes') !== null
const errors = () => [...host.querySelectorAll('.pdf-error')].map((e) => e.textContent)

/** Same name, same size, same date: only the File objects differ. */
const report = () => new File(['%PDF-1.7 '], 'report.pdf', { type: 'application/pdf', lastModified: 1 })

async function pick(file: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  await settle()
}

async function type(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })))
}

const click = (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click())

/** Settles everything waiting, and what that starts (PDF to Image renders page after page). */
async function finish(value: unknown) {
  while (pending.length > 0) {
    pending.splice(0).forEach((p) => p.resolve(value))
    await settle()
  }
}
async function fail(message: string) {
  pending.splice(0).forEach((p) => p.reject(new PdfInputError(message)))
  await settle()
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'])))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  pending.length = 0
  canvases.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const bytes = new Uint8Array(4)
const cleaned = { bytes, pages: 1, targeted: ['info'], found: [], remain: [], contentKept: true, notes: [] }

interface Case {
  name: string
  tool: ComponentType
  result: unknown
  ready?: () => Promise<void>
  /** Changes one option, and changes it back. */
  options: [change: () => Promise<void>, back: () => Promise<void>][]
}

const cases: Case[] = [
  { name: 'Compress', tool: CompressPdf, result: bytes, options: [] },
  {
    name: 'Page Numbers',
    tool: PageNumbers,
    result: bytes,
    options: [
      [() => type('#pdf-numbers-start', '3'), () => type('#pdf-numbers-start', '1')],
      [() => optionButton('Top Left'), () => optionButton('Bottom Center')],
      [() => optionButton('i, ii, iii…'), () => optionButton('1, 2, 3…')],
    ],
  },
  {
    name: 'Watermark',
    tool: Watermark,
    result: bytes,
    options: [
      [() => type('#pdf-watermark-text', 'COPY'), () => type('#pdf-watermark-text', 'DRAFT')],
      [() => type('#pdf-watermark-opacity', '60'), () => type('#pdf-watermark-opacity', '30')],
      [() => optionButton('Tile'), () => optionButton('Center')],
    ],
  },
  {
    name: 'Protect',
    tool: ProtectPdf,
    result: bytes,
    ready: async () => {
      await type('#pdf-protect-password', 'one')
      await type('#pdf-protect-confirm', 'one')
    },
    options: [[() => type('#pdf-protect-password', 'two'), () => type('#pdf-protect-password', 'one')]],
  },
  {
    name: 'Unlock',
    tool: UnlockPdf,
    result: { bytes, note: 'It had no password.' },
    options: [[() => type('#pdf-unlock-password', 'x'), () => type('#pdf-unlock-password', '')]],
  },
  {
    name: 'Remove Metadata',
    tool: RemoveMetadata,
    result: cleaned,
    options: [
      [() => click('.pdf-meta-option input'), () => click('.pdf-meta-option input')],
      [() => click('.pdf-meta-option:last-child input'), () => click('.pdf-meta-option:last-child input')],
    ],
  },
  { name: 'PDF to Text', tool: PdfToText, result: ['some text'], options: [] },
  {
    name: 'PDF to Image',
    tool: PdfToImage,
    result: undefined,
    options: [[() => click('button[aria-label="Page 2"]'), () => click('button[aria-label="Page 2"]')]],
  },
]

async function optionButton(label: string) {
  const button = [...host.querySelectorAll<HTMLElement>('button, label')].find((b) => b.textContent?.endsWith(label))
  await act(async () => (button!.querySelector('input') ?? button!).click())
}

describe.each(cases)('$name offers a result only for what made it', ({ tool, result, ready, options }) => {
  beforeEach(async () => {
    await mount(tool)
    await pick(report())
    await ready?.()
  })

  it('hides it when another file is picked, even one with the same name and size', async () => {
    await run()
    await finish(result)
    expect(offered()).toBe(true)
    await pick(report())
    expect(offered()).toBe(false)
  })

  it('hides it when the file is removed', async () => {
    await run()
    await finish(result)
    await click('.pdf-file-remove')
    expect(offered()).toBe(false)
  })

  it('hides it while an option differs', async () => {
    await run()
    await finish(result)
    for (const [change, back] of options) {
      await change()
      expect(offered()).toBe(false)
      await back()
      expect(offered()).toBe(true)
    }
  })

  it('does not show a job that finishes after the file changed', async () => {
    await run()
    await pick(report())
    await finish(result)
    expect(offered()).toBe(false)
    expect(errors()).toEqual([])
  })

  it('drops an error with the file it was about, also when it comes late', async () => {
    await run()
    await fail('That file is broken.')
    expect(errors()).toEqual(['That file is broken.'])
    await pick(report())
    expect(errors()).toEqual([])
    await run()
    await pick(report())
    await fail('That file is broken too.')
    expect(errors()).toEqual([])
  })

  it('lets a new file run while the old job is still going, and keeps the newer result', async () => {
    await run()
    const old = pending.splice(0)
    await pick(report())
    expect(host.querySelector<HTMLButtonElement>('.pdf-action-btn')!.disabled).toBe(false)
    await run()
    await finish(result)
    expect(offered()).toBe(true)
    old.forEach((p) => p.reject(new Error('late')))
    await settle()
    expect(offered()).toBe(true)
    expect(errors()).toEqual([])
  })
})

describe('Page Numbers', () => {
  it('drops the message about “Start from” once the field changes', async () => {
    await mount(PageNumbers)
    await pick(report())
    await type('#pdf-numbers-start', '0')
    await run()
    expect(errors()).toEqual(['Enter a whole number, 1 or more, for “Start from”.'])
    await type('#pdf-numbers-start', '2')
    expect(errors()).toEqual([])
  })
})

describe('Preview', () => {
  const open = async (width: number, height: number, dpr: number) => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('devicePixelRatio', dpr)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height)
    // jsdom computes no lengths for unset padding
    vi.stubGlobal('getComputedStyle', () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px' }))
    await act(async () => root.render(createElement(PdfPreviewModal, { bytes, fileName: 'out.pdf', onClose() {} })))
    await settle()
  }
  const shown = () => {
    const { canvas, width, height } = canvases.at(-1)!
    return { css: [canvas.style.width, canvas.style.height].map((v) => Math.round(parseFloat(v))), pixels: [width, height] }
  }

  it('fits the page to a phone-sized box and draws it at the screen’s density', async () => {
    await open(330, 640, 3)
    expect(shown().css).toEqual([330, 467])
    expect(shown().pixels[0]).toBeGreaterThanOrEqual(989)
    expect(shown().pixels[0]).toBeLessThanOrEqual(990)
  })

  it('zooms in and back, with the scroll box open to the keyboard only while zoomed', async () => {
    await open(330, 640, 1)
    const body = host.querySelector<HTMLElement>('.pdf-preview-body')!
    expect(body.tabIndex).toBe(-1)
    await click('button[aria-label="Zoom in"]')
    await settle()
    expect(shown().css[0]).toBe(660)
    expect(body.tabIndex).toBe(0)
    await click('button[aria-label="Fit page"]')
    await settle()
    expect(shown().css[0]).toBe(330)
  })
})
