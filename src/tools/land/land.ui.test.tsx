// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LandTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

function open(hash = '') {
  history.replaceState(null, '', `/land${hash}`)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<LandTool />))
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)
const press = (text: string) => act(() => button(text)!.click())
const fields = () => [...host.querySelectorAll<HTMLInputElement>('.land-field input')]
const side = (i: number) => host.querySelector<HTMLInputElement>(`#land-side-${i}`)
const compounds = () => [...host.querySelectorAll('.land-compound')].map((o) => o.textContent)

function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

describe('the area form', () => {
  it('starts empty, so 5 ropani is 5-0-0-0', () => {
    open()
    expect(fields().map((f) => f.value)).toEqual(['', '', '', ''])
    expect(fields().map((f) => f.placeholder)).toEqual(['e.g. 0', 'e.g. 4', 'e.g. 2', 'e.g. 1'])
    expect(host.textContent).toContain('Enter an area to see it in every unit.')
    expect(host.querySelector('[role="alert"], [aria-invalid="true"]')).toBeNull()

    type(fields()[0], '5')
    expect(compounds()[0]).toBe('5-0-0-0')
    // what is left blank counts as zero, and says so
    expect(fields().map((f) => f.placeholder)).toEqual(['0', '0', '0', '0'])
  })

  it('fills the example on request, and clears', () => {
    open()
    press('Try 0-4-2-1')
    expect(compounds()[0]).toBe('0-4-2-1')
    press('Clear')
    expect(fields().map((f) => f.value)).toEqual(['', '', '', ''])
    press('Bigha')
    expect(fields().map((f) => f.value)).toEqual(['', '', ''])
    expect(button('Try 1-5-10.5')).toBeDefined()
    press('One unit')
    expect(fields().map((f) => f.value)).toEqual([''])
    press('Try 500')
    press('Ropani')
    expect(compounds()[0]).toBe('0-15-2-3.6')
  })

  it('opens an old link as before', () => {
    open('#m=hill&v=0_4_2_1')
    expect(fields().map((f) => f.value)).toEqual(['0', '4', '2', '1'])
    expect(compounds()[0]).toBe('0-4-2-1')
  })
})

describe('undo in the plot sketch', () => {
  const measured = ['30', '40', '30', '40']
  const sides = () => measured.map((_, i) => side(i)?.value)
  const start = () => host.querySelector<HTMLSelectElement>('[aria-label="Start from a shape"]')!

  beforeEach(() => {
    open()
    press('Sketch a plot')
    measured.forEach((v, i) => type(side(i)!, v))
  })

  it('brings back a plot after Clear', () => {
    press('Clear')
    expect(side(0)).toBeNull()
    expect(button('Undo')!.disabled).toBe(false)
    press('Undo')
    expect(sides()).toEqual(measured)
  })

  it('brings it back after Start from, and through Clear then Start from', () => {
    type(start(), '3')
    expect(sides()).toEqual(['', '', '', undefined])
    press('Undo')
    expect(sides()).toEqual(measured)

    press('Clear')
    type(start(), '5')
    press('Undo')
    expect(side(0)).toBeNull()
    press('Undo')
    expect(sides()).toEqual(measured)
  })

  it('brings back the unit it was measured in', () => {
    const area = '2,400 ft²'
    ;['40', '60', '40', '60'].forEach((v, i) => type(side(i)!, v))
    expect(host.textContent).toContain(area)
    const before = compounds()

    press('Clear')
    press('metres')
    press('Undo')
    expect(host.textContent).toContain(area)
    expect(compounds()).toEqual(before)
    expect(button('feet')!.getAttribute('aria-pressed')).toBe('true')
    expect(location.hash).not.toContain('u=m')

    type(start(), '3')
    press('metres')
    press('Undo')
    expect(compounds()).toEqual(before)

    // drawing taken back step by step keeps the unit in use
    press('metres')
    press('Undo')
    expect(button('metres')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('leaves the unit alone when the plot brought back has no lengths', () => {
    measured.forEach((_, i) => type(side(i)!, ''))
    type(start(), '3')
    press('metres')
    press('Undo')
    expect(sides()).toEqual(['', '', '', ''])
    expect(button('metres')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('brings it back after an outline from Google Earth in another unit', async () => {
    const before = compounds()
    press('From Google Earth')
    const kml = '<kml><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>85.32,27.71 85.321,27.71 85.321,27.711 85.32,27.711 85.32,27.71</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>'
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'plot.kml', arrayBuffer: async () => new TextEncoder().encode(kml).buffer }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 30)) })
    press('Edit as sketch')
    expect(sides()).not.toEqual(measured)
    press('metres')
    press('Undo')
    expect(sides()).toEqual(measured)
    expect(button('feet')!.getAttribute('aria-pressed')).toBe('true')
    expect(compounds()).toEqual(before)
  })

  it('still takes back later drawing first', () => {
    type(start(), '3')
    type(side(0)!, '12')
    press('Undo') // reopens the outline, as before
    expect(side(0)!.value).toBe('12')
    expect(side(2)).toBeNull()
    for (let i = 0; i < 4; i++) press('Undo') // three corners, then the plot before them
    expect(sides()).toEqual(measured)
  })
})
