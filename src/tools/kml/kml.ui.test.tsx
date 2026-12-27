// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dxfToKml, kmlToDxf } from './convert'
import KmlTool from './index'
import { LONLAT, mutmProj } from './proj/crs'
import type { ConvertReply, ConvertRequest } from './runner'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Runs the real pipelines, as kml.worker.ts does. */
class FakeWorker {
  onmessage: ((event: MessageEvent<ConvertReply>) => void) | null = null
  postMessage({ id, fileId, name, bytes, job }: ConvertRequest) {
    const run = job.direction === 'kml-to-dxf' ? kmlToDxf(name, bytes, job.options) : dxfToKml(name, bytes, job.options, String(fileId))
    void run.then((result) => this.onmessage?.({ data: { id, result, elapsedMs: 0 } } as MessageEvent<ConvertReply>))
  }
  terminate() { this.onmessage = null }
}

const point = (x: number, y: number, comment = '') => `${comment && `999\n${comment}\n`}0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\n0\n10\n${x}\n20\n${y}\n0\nENDSEC\n0\nEOF\n`
const MUTM_DXF = point(630391.974, 3066418.735)
const KATHMANDU = '<kml><Placemark><Point><coordinates>85.32,27.71</coordinates></Point></Placemark></kml>'

let host: HTMLDivElement
let root: Root

beforeEach(async () => {
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<KmlTool />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })

async function open(name: string, text: string) {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!
  const bytes = new TextEncoder().encode(text)
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, arrayBuffer: async () => bytes.buffer }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
}

async function choose(mode: string) {
  const select = host.querySelector<HTMLSelectElement>('[aria-label="Projection"]')!
  await act(async () => { select.value = mode; select.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
}

async function typeZone(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(zone(), value)
    zone().dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

async function typeProj(value: string) {
  const area = host.querySelector<HTMLTextAreaElement>('[aria-label="PROJ string"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

async function press(name: string) {
  await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!.click())
  await settle()
}

const zone = () => host.querySelector<HTMLInputElement>('[aria-label="UTM zone"]')!
const mode = () => host.querySelector<HTMLSelectElement>('[aria-label="Projection"]')!.value
const download = () => host.querySelector('.kml-download')
const meridian = (m: number) => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="MUTM central meridian"] button')].find((b) => b.textContent === `${m}° E`)!

it('converts a DXF only once its UTM zone is set', async () => {
  await open('plot.dxf', MUTM_DXF)
  await choose('utm')
  expect(zone().value).toBe('')
  expect(download()).toBeNull()
  expect(host.textContent).toContain('Enter a UTM zone from 1 to 60 to write the KML.')
  await typeZone('61')
  expect(download()).toBeNull()
  expect(zone().getAttribute('aria-invalid')).toBe('true')
  await typeZone('45')
  expect(download()).not.toBeNull()
  expect(host.textContent).toContain('UTM zone 45N (WGS84)')
})

it('reads a DXF in Nepal MUTM once its meridian is picked', async () => {
  await open('plot.dxf', MUTM_DXF)
  await choose('mutm')
  expect(download()).toBeNull()
  expect(host.textContent).toContain('EPSG:6208')
  await act(async () => meridian(84).click())
  await settle()
  expect(download()).not.toBeNull()
  expect(host.textContent).toContain('Lands at 27.71000, 85.32000')
})

it('starts from the zone of the data for a KML, and forgets it for the next DXF', async () => {
  await open('ktm.kml', KATHMANDU)
  await choose('utm')
  expect(zone().value).toBe('45')
  expect(host.textContent).toContain('UTM zone 45N (WGS84)')
  await choose('mutm')
  expect(meridian(84).getAttribute('aria-pressed')).toBe('true')
  expect(download()).not.toBeNull()

  await choose('utm')
  await typeZone('44')
  expect(host.textContent).toContain('UTM zone 44N (WGS84)')
  await open('plot.dxf', MUTM_DXF)
  expect(mode()).toBe('none')
  expect(download()).toBeNull()
  await choose('utm')
  expect(zone().value).toBe('')
})

const UTM44 = 'CRS: +proj=utm +zone=44 +datum=WGS84 +units=m +no_defs'

it('takes each DXF’s own comment, and waits when the next one has none', async () => {
  await open('first.dxf', point(500000, 3000000, UTM44))
  expect(host.textContent).toContain('UTM zone 44N')
  await open('second.dxf', point(630391.974, 3066418.735, `CRS: ${mutmProj(84)}`))
  expect(host.textContent).toContain('Lands at 27.71000, 85.32000')
  await open('third.dxf', MUTM_DXF)
  expect(mode()).toBe('none')
  expect(download()).toBeNull()
})

it('points out a file that names another grid than the one picked', async () => {
  await open('first.dxf', MUTM_DXF)
  await choose('utm')
  await typeZone('45')
  await open('second.dxf', point(500000, 3000000, UTM44))
  expect(host.textContent).toContain('UTM zone 45N (WGS84)')
  expect(host.textContent).toContain('This file says it was drawn in')
  await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Use the file’s grid')!.click())
  await settle()
  expect(host.textContent).toContain('UTM zone 44N')
  expect(host.textContent).not.toContain('This file says')
})

it('keeps a picked meridian for the next KML', async () => {
  await open('one.kml', KATHMANDU)
  await choose('mutm')
  await act(async () => meridian(87).click())
  await open('two.kml', KATHMANDU)
  expect(meridian(87).getAttribute('aria-pressed')).toBe('true')
})

it('trusts a CRS comment on opening, but not over a later choice', async () => {
  await open('ours.dxf', point(500000, 3000000, 'CRS: +proj=utm +zone=44 +datum=WGS84 +units=m +no_defs'))
  expect(mode()).toBe('custom')
  expect(download()).not.toBeNull()
  await choose('utm')
  expect(mode()).toBe('utm')
  expect(download()).toBeNull()
})

it('points out a file that says it is in longitude/latitude', async () => {
  await open('first.dxf', MUTM_DXF)
  await choose('utm')
  await typeZone('45')
  await open('degrees.dxf', point(85.32, 27.71, `CRS: ${LONLAT}`))
  expect(host.textContent).toContain('This file says it was drawn in Longitude / latitude')
  await press('Use the file’s grid')
  expect(mode()).toBe('lonlat')
  expect(host.textContent).toContain('Lands at 27.71000, 85.32000')
  expect(host.textContent).not.toContain('This file says')
  // the grid was that file's, not a pick for the next one
  await open('third.dxf', MUTM_DXF)
  expect(mode()).toBe('none')
})

it('does not call the same grid written another way a different one', async () => {
  await open('first.dxf', MUTM_DXF)
  await choose('custom')
  await typeProj('+proj=utm +zone=44 +datum=WGS84 +units=m +no_defs +type=crs')
  await open('second.dxf', point(500000, 3000000, UTM44))
  expect(host.textContent).toContain('Using UTM zone 44N (WGS84)')
  expect(download()).not.toBeNull()
  expect(host.textContent).not.toContain('This file says')
})

it.each(['webmerc', 'lonlat', 'custom'])('waits for the grid of a DXF opened after a KML exported in %s', async (picked) => {
  await open('ktm.kml', KATHMANDU)
  await choose(picked)
  if (picked === 'custom') await typeProj('+proj=utm +zone=44 +datum=WGS84 +units=m')
  expect(download()).not.toBeNull()
  await open('plot.dxf', MUTM_DXF)
  expect(mode()).toBe('none')
  expect(download()).toBeNull()
  expect(host.textContent).toContain('Choose the drawing’s coordinate system to write the KML.')
})

it('forgets the grid when the file is closed', async () => {
  await open('ktm.kml', KATHMANDU)
  await choose('webmerc')
  await press('Close file')
  expect(mode()).toBe('auto')
  await open('plot.dxf', MUTM_DXF)
  expect(mode()).toBe('none')
  expect(download()).toBeNull()
})
