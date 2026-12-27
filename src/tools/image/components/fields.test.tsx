/**
 * The crop's number fields, the size-target note and the row's warning, rendered for real.
 * @vitest-environment jsdom
 */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CROP, type CropEntry, type CropOptions } from '../lib/crop'
import type { InFormat } from '../lib/formats'
import { DEFAULT_OPTIONS, type Pipeline } from '../useImagePipeline'
import { ItemList } from './ItemList'
import { Panels } from './Panels'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

describe('the crop fields', () => {
  const applied = vi.fn()

  /** Panels over just enough pipeline to hold one 3000 × 2000 picture's crop. */
  function Crop() {
    const [crop, setCrop] = useState<CropOptions>(DEFAULT_CROP)
    const [item] = useState({ id: 'a', source: 'png', status: 'queued', file: new File([], 'a.png') })
    const pipeline = {
      items: [item],
      options: { ...DEFAULT_OPTIONS, crop },
      setCropRect: (id: string, entry: CropEntry) => {
        applied(entry.rect.width)
        setCrop((prev) => ({ ...prev, rects: { [id]: entry } }))
      },
    } as unknown as Pipeline
    return <Panels panels={['crop']} pipeline={pipeline} />
  }

  const width = () => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Width'))!.querySelector('input')!
  /** One edit as the browser reports it; a step from the arrow keys has no inputType. */
  const edit = (value: string, inputType = 'insertText') => act(() => {
    setValue.call(width(), value)
    width().dispatchEvent(inputType ? new InputEvent('input', { bubbles: true, inputType }) : new Event('input', { bubbles: true }))
  })

  beforeEach(async () => {
    applied.mockClear()
    vi.stubGlobal('Image', class {
      naturalWidth = 3000
      naturalHeight = 2000
      onload = () => undefined
      set src(_: string) { setTimeout(() => this.onload()) }
    })
    URL.createObjectURL = () => 'blob:a'
    URL.revokeObjectURL = () => undefined
    act(() => root.render(<Crop />))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    act(() => width().focus())
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('can be emptied and retyped; only the finished number is applied', () => {
    expect(width().value).toBe('3000')
    for (const text of ['300', '30', '3', '']) {
      edit(text, 'deleteContentBackward')
      expect(width().value).toBe(text)
    }
    for (const text of ['1', '12', '120', '1200']) {
      edit(text)
      expect(width().value).toBe(text)
    }
    expect(applied).not.toHaveBeenCalled()
    act(() => width().blur())
    expect(applied.mock.calls).toEqual([[1200]])
    expect(width().value).toBe('1200')
  })

  it('applies on Enter and then shows the value the limits allow', () => {
    edit('1200')
    edit('9000')
    act(() => { width().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(width().value).toBe('3000')
  })

  it('goes back to the last value when left empty', () => {
    edit('', 'deleteContentBackward')
    act(() => width().blur())
    expect(applied).not.toHaveBeenCalled()
    expect(width().value).toBe('3000')
  })

  it('steps at once with the arrow keys', () => {
    edit('2999', '')
    expect(applied.mock.calls).toEqual([[2999]])
  })
})

describe('the size-target note', () => {
  const render = (sources: InFormat[], status = 'queued') => {
    const pipeline = {
      options: { ...DEFAULT_OPTIONS, useTarget: true },
      setOption: () => undefined,
      items: sources.map((source, i) => ({ id: `f${i}`, source, status })),
    } as unknown as Pipeline
    act(() => root.render(<Panels panels={['target']} pipeline={pipeline} />))
    return host.querySelector('.image-note-warn')?.textContent ?? null
  }

  it('warns for a queued PNG or GIF under Keep original', () => {
    expect(render(['png', 'jpeg'])).toMatch(/^PNG has no quality setting, so the only way down is scaling/)
    expect(render(['gif', 'png'])).toMatch(/^PNG and GIF have no quality setting/)
  })

  it('stays quiet for lossy files, an empty queue and files that were turned away', () => {
    expect(render(['jpeg', 'webp'])).toBeNull()
    expect(render([])).toBeNull()
    expect(render(['unknown'], 'rejected')).toBeNull()
  })
})

describe('the result row', () => {
  it('marks the size-target warning apart from the routine notes', () => {
    const shrunk = 'Shrunk to 539 × 337 px to reach 200 KB'
    const note = 'Any transparency was flattened onto #ffffff'
    const result = {
      name: 'shot.png', url: 'blob:x', bytes: 1, width: 539, height: 337, sourceWidth: 1600, sourceHeight: 1000,
      crop: null, format: 'png', attempts: 5, targetWarning: shrunk, warnings: [shrunk, note],
    }
    const item = { id: 'a', source: 'png', status: 'done', error: null, file: new File(['x'], 'shot.png'), result }
    const pipeline = { items: [item], results: [item], totals: { before: 1, after: 1, saved: 0 } } as unknown as Pipeline
    act(() => root.render(<ItemList pipeline={pipeline} />))
    expect([...host.querySelectorAll('.image-item-warning-strong')].map((p) => p.lastChild?.textContent)).toEqual([shrunk])
    expect(host.querySelectorAll('.image-item-warning').length).toBe(2)
  })
})
