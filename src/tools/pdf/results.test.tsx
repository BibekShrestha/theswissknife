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
import { IMAGE_SIZES } from './lib/shrink'
import { CompressPdf } from './tools/CompressPdf'
import { FillSign } from './tools/FillSign'
import { ImageToPdf } from './tools/ImageToPdf'
import { MergePdf } from './tools/MergePdf'
import { PageNumbers } from './tools/PageNumbers'
import { PdfToImage } from './tools/PdfToImage'
import { PdfToText } from './tools/PdfToText'
import { ProtectPdf } from './tools/ProtectPdf'
import { RemoveMetadata } from './tools/RemoveMetadata'
import { RemovePages } from './tools/RemovePages'
import { ReorderPages } from './tools/ReorderPages'
import { RotatePdf } from './tools/RotatePdf'
import { SplitPdf } from './tools/SplitPdf'
import { UnlockPdf } from './tools/UnlockPdf'
import { Watermark } from './tools/Watermark'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  /** The job's options, for its progress reports. */
  opts?: { onProgress?: (value: number) => void }
}
/** Every job, page render included, waits here until the test settles it. */
const pending = vi.hoisted(() => [] as Pending[])
const wait = vi.hoisted(() => (opts?: Pending['opts']) => new Promise<unknown>((resolve, reject) => pending.push({ resolve, reject, opts })))

vi.mock('./runner', () => ({ runPdfJob: (_job: string, _args: unknown, opts?: Pending['opts']) => wait(opts), closePdfRunner() {} }))
vi.mock('./lib/pdfjs', () => ({ getPdfJs: async () => ({ getDocument: () => ({ promise: Promise.resolve(fakeDoc()), destroy: async () => {} }) }) }))
// thumbnails draw through pdf.js too; only PDF to Image's own renders are of interest
vi.mock('./components/PageThumb', () => ({ PageThumb: () => null }))
vi.mock('./ops/read', async (original) => ({
  ...(await original<typeof import('./ops/read')>()),
  extractText: () => wait(),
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
const photo = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'photo.png', { type: 'image/png', lastModified: 1 })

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
  // jsdom has neither; Image to PDF's list shows each image from one
  Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL() {} })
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
  /** The file to pick; a PDF unless given. */
  file?: () => File
  /** What a newly picked file still needs before the job can run. */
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
  { name: 'Merge', tool: MergePdf, result: { bytes, notes: ['A note.'] }, ready: () => pick(report()), options: [] },
  {
    name: 'Split',
    tool: SplitPdf,
    result: bytes,
    ready: async () => {
      await optionButton('Extract pages')
      await click('button[aria-label="Page 1"]')
    },
    options: [
      [() => click('button[aria-label="Page 2"]'), () => click('button[aria-label="Page 2"]')],
      [() => optionButton('Split into files'), () => optionButton('Extract pages')],
    ],
  },
  {
    name: 'Remove Pages',
    tool: RemovePages,
    result: bytes,
    ready: () => click('button[aria-label="Page 1"]'),
    options: [[() => click('button[aria-label="Page 2"]'), () => click('button[aria-label="Page 2"]')]],
  },
  {
    name: 'Rotate',
    tool: RotatePdf,
    result: bytes,
    ready: () => click('button[aria-label="Turn page 1 right"]'),
    options: [[() => click('button[aria-label="Turn page 2 left"]'), () => click('button[aria-label="Turn page 2 right"]')]],
  },
  {
    name: 'Reorder',
    tool: ReorderPages,
    result: bytes,
    ready: () => optionButton('Reverse'),
    options: [[() => optionButton('Reverse'), () => optionButton('Reverse')]],
  },
  {
    name: 'Image to PDF',
    tool: ImageToPdf,
    result: bytes,
    file: photo,
    options: [[() => optionButton(IMAGE_SIZES[1].label), () => optionButton(IMAGE_SIZES[0].label)]],
  },
]

async function optionButton(label: string) {
  const button = [...host.querySelectorAll<HTMLElement>('button, label')].find((b) => b.textContent?.endsWith(label))
  await act(async () => (button!.querySelector('input') ?? button!).click())
}

describe.each(cases)('$name offers a result only for what made it', ({ tool, result, file = report, ready, options }) => {
  beforeEach(async () => {
    await mount(tool)
    await pick(file())
    await ready?.()
  })

  it('hides it when another file is picked, even one with the same name and size', async () => {
    await run()
    await finish(result)
    expect(offered()).toBe(true)
    await pick(file())
    expect(offered()).toBe(false)
  })

  it('hides it when the file is removed', async () => {
    await run()
    await finish(result)
    await click('button[aria-label^="Remove "]')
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
    await pick(file())
    await finish(result)
    expect(offered()).toBe(false)
    expect(errors()).toEqual([])
  })

  it('drops an error with the file it was about', async () => {
    await run()
    await fail('That file is broken.')
    expect(errors()).toEqual(['That file is broken.'])
    await pick(file())
    expect(errors()).toEqual([])
  })

  it('does not show an error that comes after the file changed', async () => {
    await run()
    await pick(file())
    await fail('That file is broken.')
    expect(errors()).toEqual([])
  })

  it('lets a new file run while the old job is still going, and keeps the newer result', async () => {
    await run()
    const old = pending.splice(0)
    await pick(file())
    await ready?.()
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

it('Split shows a failed job even while “Pages per file” has its own message', async () => {
  await mount(SplitPdf)
  await pick(report())
  await click('button[aria-label="Split between page 1 and 2"]')
  await run()
  await type('.pdf-page-bar-every input', '0')
  await optionButton('Split evenly')
  await fail('That file is broken.')
  expect(errors()).toEqual([expect.stringContaining('Enter a whole number of pages'), 'That file is broken.'])
})

describe('Merge', () => {
  beforeEach(async () => {
    await mount(MergePdf)
    await pick(report())
    await pick(report())
  })

  it('does not show a merge of files that were reordered or removed while it ran', async () => {
    const edits = ['button[aria-label="Move report.pdf down"]', 'button[aria-label="Remove report.pdf"]']
    for (const edit of edits) {
      await run()
      expect(pending).toHaveLength(1)
      await click(edit)
      await finish({ bytes, notes: [] })
      expect(offered()).toBe(false)
    }
  })

  it('shows only the newer run’s progress', async () => {
    await run()
    const [old] = pending.splice(0)
    await pick(report())
    await run()
    await act(async () => old.opts!.onProgress!(1))
    expect(host.querySelector('.pdf-progress')).toBeNull()
    await act(async () => pending[0].opts!.onProgress!(1))
    expect(host.querySelector('.pdf-progress-label')!.textContent).toContain('33%')
  })
})

describe('Fill & Sign', () => {
  const form = { xfa: 'none', pageCount: 2, signed: 0, needAppearances: false, fields: [{ name: 'city', kind: 'text', readOnly: false, required: false, value: '', widgets: [] }] }
  const flatten = () => click('.pdf-fs-finish input[type="checkbox"]')
  const written = { bytes, notes: [] }

  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    await mount(FillSign)
    await pick(report())
    await finish(form)
    await flatten()
  })

  it('offers a result only for the values, items and Flatten it was made from', async () => {
    let typed = 0
    const edits = [flatten, () => type('#pdf-fs-f0', `Ward ${++typed}`), () => optionButton('Checkmark')]
    for (const edit of edits) {
      // before the job ends, then after
      await run()
      expect(pending).toHaveLength(1)
      await edit()
      await finish(written)
      expect(offered()).toBe(false)
      if (edit === flatten) await flatten()
      await run()
      await finish(written)
      expect(offered()).toBe(true)
      await edit()
      expect(offered()).toBe(false)
      if (edit === flatten) await flatten()
    }
  })

  it('drops an error about values that have changed since', async () => {
    await run()
    await type('#pdf-fs-f0', 'Pokhara')
    await fail('That file is broken.')
    expect(errors()).toEqual([])
  })

  it('does not show a job that finishes after another file was opened', async () => {
    await run()
    const old = pending.splice(0)
    await pick(report())
    await finish(form)
    old.forEach((p) => p.resolve(written))
    await settle()
    expect(offered()).toBe(false)
    expect(host.querySelector<HTMLButtonElement>('.pdf-action-btn')!.disabled).toBe(false)
  })

  it('says why there is nothing to write until something changes', async () => {
    await flatten()
    await run()
    expect(errors()).toEqual(['Nothing to write yet: fill in a field, place something on a page, or tick Flatten.'])
    await type('#pdf-fs-f0', 'Pokhara')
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
