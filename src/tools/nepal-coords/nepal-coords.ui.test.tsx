// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import NepalCoordsTool from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  history.replaceState(null, '', '/nepal-coords')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<NepalCoordsTool />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function paste(text: string) {
  const area = host.querySelector<HTMLTextAreaElement>('.ncoord-textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const summary = () => host.querySelector('.ncoord-batch-summary > span')!.textContent
const mismatch = () => host.querySelector('.ncoord-mismatch')
const pressed = () => host.querySelector('[aria-label="Batch input is"] [aria-pressed="true"]')!

it('offers to switch when latitude/longitude is pasted into a MUTM list', () => {
  paste('KTM,27.7056,85.3147')
  expect(mismatch()!.textContent).toContain('These look like latitude/longitude')
  expect(pressed().textContent).toBe('MUTM E/N') // never switched silently
  expect(summary()).toBe('0 converted, 1 outside Nepal')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(mismatch()).toBeNull()
  expect(pressed().textContent).toBe('Lat/lon')
  expect(document.activeElement).toBe(pressed())
  expect(summary()).toBe('1 converted')
  expect(host.querySelector('.ncoord-table')!.textContent).toContain('27.70560000')
})

it('offers the reverse, and counts bad and outside lines apart', () => {
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Lat/lon')!.click())
  paste('630391.974,3066418.735')
  expect(mismatch()!.textContent).toContain('These look like MUTM')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(summary()).toBe('1 converted')
  paste('A,630391.974,3066418.735\nB,630391,1000000\nC,x,3066418')
  expect(mismatch()).toBeNull()
  expect(summary()).toBe('1 converted, 1 outside Nepal, 1 not converted')
})

const zoneButton = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Batch zone"] button')].find((b) => b.textContent === label)!

it('switches to each point’s own zone, unless one was picked', () => {
  paste('BIR,26.4525,87.2718')
  act(() => mismatch()!.querySelector('button')!.click())
  expect(zoneButton('Nearest each').getAttribute('aria-pressed')).toBe('true')
  expect(summary()).toBe('1 converted')
  act(() => zoneButton('84° E').click())
  expect(summary()).toBe('1 converted (1 far from the chosen zone)')
  const kind = (label: string) => act(() => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Batch input is"] button')].find((b) => b.textContent === label)!.click())
  kind('MUTM E/N')
  kind('Lat/lon')
  expect(zoneButton('84° E').getAttribute('aria-pressed')).toBe('true')
})
