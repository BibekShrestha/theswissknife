import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { dxfToKml, kmlToDxf, sniff, type DxfToKmlOptions, type KmlToDxfOptions } from './convert'
import { readKml } from './kml/read'
import { mutmProj } from './proj/crs'
import { SAMPLE_KML } from './sample'
import fixtureText from './fixtures/entities.dxf?raw'

const enc = (s: string) => new TextEncoder().encode(s)
const toDxf: KmlToDxfOptions = { crs: 'utm-auto', units: 'crs', altitude: false, labels: true, folders: true }
const toKml: DxfToKmlOptions = { crs: '', units: 'auto', altitude: false, polygons: true, texts: true, includeHidden: false, kmz: false }

async function sampleDxf(options = toDxf) {
  const result = await kmlToDxf('bern.kml', enc(SAMPLE_KML), options)
  if (!result.ok) throw new Error(result.error)
  return result.summary
}

describe('KML → DXF → KML', () => {
  it('projects into the UTM zone at the data and back to the same places', async () => {
    const dxf = await sampleDxf()
    expect(dxf.crs?.label).toBe('UTM zone 32N (WGS84)')
    expect(dxf.output?.name).toBe('bern.dxf')

    const back = await dxfToKml('bern.dxf', enc(dxf.output!.data as string), toKml)
    if (!back.ok) throw new Error(back.error)
    // The CRS comment the DXF carries is offered back.
    expect(back.summary.needsCrs).toBe(true)
    expect(back.summary.suggestion?.proj).toBe('+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs')

    const done = await dxfToKml('bern.dxf', enc(dxf.output!.data as string), { ...toKml, crs: back.summary.suggestion!.proj })
    if (!done.ok) throw new Error(done.error)
    const original = readKml(SAMPLE_KML)
    const round = readKml(done.summary.output!.data as string)
    const route = (r: typeof original) => r.features.find((f) => f.geometry.type === 'line')!.geometry
    const a = route(original), b = route(round)
    if (a.type !== 'line' || b.type !== 'line') throw new Error('no route')
    expect(b.coords.length).toBe(a.coords.length)
    for (let i = 0; i < a.coords.length; i += 3) {
      expect(Math.abs(a.coords[i] - b.coords[i])).toBeLessThan(1e-8)
      expect(Math.abs(a.coords[i + 1] - b.coords[i + 1])).toBeLessThan(1e-8)
    }
    // Folders survive as layers (R12-cleaned). A DXF POINT has no name, so
    // names come back through the TEXT labels written beside the points.
    expect(round.layers).toEqual(['Site', 'Routes', 'Points_of_interest'])
    expect(round.features.filter((f) => f.name === 'Bärengraben')).toHaveLength(1)
  })

  it('keeps altitude as Z when asked', async () => {
    const kml = SAMPLE_KML.replace('7.44795,46.94799,0', '7.44795,46.94799,542.5')
    const result = await kmlToDxf('z.kml', enc(kml), { ...toDxf, altitude: true })
    if (!result.ok) throw new Error(result.error)
    expect(result.summary.output!.data).toMatch(/\n30\r\n542\.5\r\n/)
  })

  it('writes US survey feet when the CRS says so', async () => {
    const proj = '+proj=lcc +lat_0=33.5 +lon_0=-118 +lat_1=35.4666666666667 +lat_2=34.0333333333333 +x_0=2000000.0001016 +y_0=500000.0001016 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=us-ft +no_defs'
    const kml = '<kml><Placemark><Point><coordinates>-118.24,34.05</coordinates></Point></Placemark></kml>'
    const result = await kmlToDxf('la.kml', enc(kml), { ...toDxf, crs: proj })
    if (!result.ok) throw new Error(result.error)
    // pyproj: 6487519.9…, 1841047.4… US ft (see proj/reference.json).
    const ref = (await import('./proj/reference.json')).default.find((r) => r.proj === proj)!.points[0]
    const text = result.summary.output!.data as string
    expect(text).toContain(`\r\n10\r\n${ref[2].toFixed(4).replace(/0+$/, '')}`)
  })

  it('declares its units, so AutoCAD does not read metres as inches', async () => {
    const text = (await sampleDxf()).output!.data as string
    // Decimal linear units, metres, metric.
    expect(text).toMatch(/\$LUNITS\r\n70\r\n2\r\n/)
    expect(text).toMatch(/\$INSUNITS\r\n70\r\n6\r\n/)
    expect(text).toMatch(/\$MEASUREMENT\r\n70\r\n1\r\n/)
  })

  it('writes feet when asked, and the feet drawing reads back to the same places', async () => {
    const metres = await sampleDxf()
    const feet = await sampleDxf({ ...toDxf, units: 'ft' })
    const text = feet.output!.data as string
    expect(text).toMatch(/\$INSUNITS\r\n70\r\n2\r\n/)
    expect(text).toMatch(/\$MEASUREMENT\r\n70\r\n0\r\n/)
    // The CRS comment would claim metres; a rescaled file doesn't carry it.
    expect(text).not.toMatch(/\r\nCRS: /)
    expect(feet.facts.find(([k]) => k === 'Drawing units')?.[1]).toBe('feet, decimal ($INSUNITS 2)')
    // Every coordinate is the metre value / 0.3048.
    const first = (t: string) => Number(/\nVERTEX\r\n8\r\n[^\r]*\r\n10\r\n([^\r]+)/.exec(t)![1])
    expect(first(text)).toBeCloseTo(first(metres.output!.data as string) / 0.3048, 3)

    const back = await dxfToKml('bern.dxf', enc(text), { ...toKml, crs: metres.crs!.proj })
    if (!back.ok) throw new Error(back.error)
    const route = (r: ReturnType<typeof readKml>) => r.features.find((f) => f.geometry.type === 'line')!.geometry
    const a = route(readKml(SAMPLE_KML)), b = route(readKml(back.summary.output!.data as string))
    if (a.type !== 'line' || b.type !== 'line') throw new Error('no route')
    for (let i = 0; i < a.coords.length; i += 3) expect(Math.abs(a.coords[i] - b.coords[i])).toBeLessThan(1e-8)
  })

  it('reads an architectural-units drawing without $INSUNITS as inches', async () => {
    const dxf = '0\nSECTION\n2\nHEADER\n9\n$LUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\n0\n10\n19685039.37\n20\n204724409.45\n0\nENDSEC\n0\nEOF\n'
    const result = await dxfToKml('in.dxf', enc(dxf), { ...toKml, crs: '+proj=utm +zone=32 +datum=WGS84' })
    if (!result.ok) throw new Error(result.error)
    expect(result.summary.insunits).toBe(1)
    expect(result.summary.notes.map((n) => n.text).join()).toMatch(/architectural units.*inches/)
    const g = readKml(result.summary.output!.data as string).features[0].geometry
    // 19,685,039.37 in = 500,000 m: the zone's central meridian.
    expect(g.type === 'point' && g.at[0]).toBeCloseTo(9, 6)
  })

  it('reports the UTM grid scale and offers a local grid that measures like the ground', async () => {
    // pyproj: the courtyard ring is 50,358.117 m² on WGS84; UTM 32N scales areas by 0.999542 at the data.
    const utm = await sampleDxf()
    expect(utm.facts.find(([k]) => k === 'Grid scale (areas)')?.[1]).toMatch(/^0\.99954\d — 0\.046% smaller/)
    expect(utm.notes.map((n) => n.text).join()).toMatch(/distances 0\.023% shorter and areas 0\.046% smaller.*Local grid/)

    const local = await sampleDxf({ ...toDxf, crs: 'local-tm' })
    expect(local.crs?.label).toBe('Local grid centred on the data (true ground distances)')
    expect(local.facts.find(([k]) => k === 'Grid scale (areas)')?.[1]).toMatch(/same as on the ground/)
    // The outer ring of the courtyard as written: its shoelace area is the ground area.
    const text = local.output!.data as string
    const firstPolyline = text.split('\r\n0\r\nPOLYLINE\r\n')[1].split('\r\n0\r\nSEQEND')[0]
    const xy = [...firstPolyline.matchAll(/\r\n10\r\n([^\r]+)\r\n20\r\n([^\r]+)/g)].slice(1).map((m) => [Number(m[1]), Number(m[2])])
    const area = Math.abs(xy.reduce((sum, p, i) => { const q = xy[(i + 1) % xy.length]; return sum + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
    expect(Math.abs(area - 50358.117) / 50358.117).toBeLessThan(2e-6)
    // And it reads back through its CRS comment like any other grid.
    const back = await dxfToKml('bern.dxf', enc(text), toKml)
    expect(back.ok && back.summary.suggestion?.proj).toMatch(/^\+proj=tmerc \+lat_0=46\.947450 \+lon_0=7\.449785 \+k=1/)
  })

  it('reads and writes KMZ', async () => {
    const zip = new JSZip()
    zip.file('doc.kml', SAMPLE_KML)
    zip.file('files/icon.png', new Uint8Array([1, 2, 3]))
    const kmz = await zip.generateAsync({ type: 'uint8array' })
    expect(sniff(kmz, 'site.kmz')).toBe('kml-to-dxf')
    const result = await kmlToDxf('site.kmz', kmz, toDxf)
    if (!result.ok) throw new Error(result.error)
    expect(result.summary.notes[0].text).toMatch(/Read doc\.kml from the KMZ; 1 other file/)

    const back = await dxfToKml('site.dxf', enc(result.summary.output!.data as string), { ...toKml, crs: result.summary.crs!.proj, kmz: true })
    if (!back.ok) throw new Error(back.error)
    expect(back.summary.output!.name).toBe('site.kmz')
    const unzipped = await JSZip.loadAsync(back.summary.output!.data as Uint8Array)
    expect(readKml(await unzipped.file('doc.kml')!.async('string')).features.length).toBeGreaterThan(5)
  })
})

describe('DXF → KML', () => {
  const fixture = enc(fixtureText)

  it('counts entities as drawn, nested block references included', async () => {
    const result = await dxfToKml('entities.dxf', fixture, { ...toKml, crs: '+proj=utm +zone=32 +datum=WGS84' })
    if (!result.ok) throw new Error(result.error)
    expect(Object.fromEntries(result.summary.counts)).toMatchObject({ INSERT: 5, LWPOLYLINE: 1, HATCH: 1, SPLINE: 2, TEXT: 1, MTEXT: 1 })
  })

  it('scales drawing units into the CRS units, from $INSUNITS or the menu', async () => {
    const dxf = (insunits: number) => `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${insunits}\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\n0\n10\n500000000\n20\n5200000000\n0\nENDSEC\n0\nEOF\n`
    const at = async (text: string, units = 'auto') => {
      const result = await dxfToKml('mm.dxf', enc(text), { ...toKml, crs: '+proj=utm +zone=32 +datum=WGS84', units })
      if (!result.ok) throw new Error(result.error)
      const g = readKml(result.summary.output!.data as string).features[0].geometry
      return g.type === 'point' ? g.at.slice(0, 2) : []
    }
    const [lon, lat] = await at(dxf(4))
    expect(lon).toBeCloseTo(9, 9)
    expect(lat).toBeCloseTo(46.93, 1)
    expect(await at(dxf(0), 'mm')).toEqual([lon, lat])
  })

  it('suggests degrees for drawings in longitude/latitude', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n7.4\n20\n46.9\n11\n7.5\n21\n47.0\n0\nENDSEC\n0\nEOF\n'
    const result = await dxfToKml('deg.dxf', enc(dxf), toKml)
    if (!result.ok) throw new Error(result.error)
    expect(result.summary.suggestion?.proj).toBe('+proj=longlat +datum=WGS84 +no_defs')
  })

  it('says when the grid in the file’s comment is not the one it was read in', async () => {
    const utm44 = '+proj=utm +zone=44 +datum=WGS84 +units=m +no_defs'
    const differs = async (comment: string, crs: string, units = 'auto', at = [650000, 3000000]) => {
      const dxf = `${comment && `999\nCRS: ${comment}\n`}0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n${at[0]}\n20\n${at[1]}\n11\n${at[0] + 1}\n21\n${at[1] + 1}\n0\nENDSEC\n0\nEOF\n`
      const result = await dxfToKml('grid.dxf', enc(dxf), { ...toKml, crs, units })
      if (!result.ok) throw new Error(result.error)
      return result.summary.suggestion?.differs
    }
    // the same grid, written another way
    expect(await differs(utm44, utm44)).toBe(false)
    expect(await differs(utm44, '  +units=m +type=crs +zone=44 +proj=utm +ellps=WGS84')).toBe(false)
    expect(await differs(utm44, '+proj=tmerc +lat_0=0 +lon_0=81 +k_0=0.9996 +x_0=500000 +y_0=0 +datum=WGS84')).toBe(false)
    expect(await differs(mutmProj(84), mutmProj(84).replace('+k=', '+k_0='))).toBe(false)
    // drawing units picked by hand make the grid's own unit irrelevant
    expect(await differs(utm44, utm44.replace('=m ', '=ft '), 'm')).toBe(false)

    // another grid, however close
    expect(await differs(utm44, utm44.replace('44', '45'))).toBe(true)
    expect(await differs(utm44, utm44.replace('=m ', '=ft '))).toBe(true)
    expect(await differs(mutmProj(84), mutmProj(84).replace('293.17', '293.67'))).toBe(true)
    expect(await differs('+proj=longlat +datum=WGS84 +no_defs', utm44, 'auto', [85.32, 27.71])).toBe(true)

    // nothing to compare: no comment (a degrees guess is not the file's word), or one that can't be read
    expect(await differs('', utm44, 'auto', [85.32, 27.71])).toBeUndefined()
    expect(await differs('+proj=nope', utm44)).toBeUndefined()
  })

  it('puts a Nepal MUTM drawing where it belongs, and back', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\n0\n10\n630391.974\n20\n3066418.735\n0\nENDSEC\n0\nEOF\n'
    const unset = await dxfToKml('mutm.dxf', enc(dxf), toKml)
    if (!unset.ok) throw new Error(unset.error)
    expect(unset.summary.output).toBeUndefined()
    expect(unset.summary.notes[0].text).toMatch(/UTM, or in MUTM if the drawing is from Nepal/)

    const result = await dxfToKml('mutm.dxf', enc(dxf), { ...toKml, crs: mutmProj(84) })
    if (!result.ok) throw new Error(result.error)
    const kml = result.summary.output!.data as string
    const g = readKml(kml).features[0].geometry
    if (g.type !== 'point') throw new Error('no point')
    expect(g.at[0]).toBeCloseTo(85.32, 7)
    expect(g.at[1]).toBeCloseTo(27.71, 7)

    // The meridian comes from the data; a 2D shift drifts about 2 mm, as in PROJ.
    const back = await kmlToDxf('mutm.kml', enc(kml), { ...toDxf, crs: 'mutm-auto' })
    if (!back.ok) throw new Error(back.error)
    expect(back.summary.crs).toEqual({ label: 'Nepal MUTM 84° E (EPSG:6208 shift to WGS84)', proj: mutmProj(84) })
    expect(back.summary.center!.lon).toBeCloseTo(85.32, 6)
    const [, e, n] = /\r\nPOINT\r\n8\r\n[^\r]*\r\n(?:62\r\n[^\r]*\r\n)?10\r\n([^\r]+)\r\n20\r\n([^\r]+)/.exec(back.summary.output!.data as string)!
    expect(Math.abs(Number(e) - 630391.974)).toBeLessThan(0.01)
    expect(Math.abs(Number(n) - 3066418.735)).toBeLessThan(0.01)
  })

  it('says when no coordinate lands on Earth', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\n0\n10\n1e12\n20\n1e12\n0\nENDSEC\n0\nEOF\n'
    const result = await dxfToKml('far.dxf', enc(dxf), { ...toKml, crs: '+proj=longlat +datum=WGS84' })
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/No coordinate lands on the Earth/) })
  })
})

describe('sniff', () => {
  it('names DWG and binary DXF instead of failing on them', () => {
    expect(sniff(enc('AC1032\0\0\0'), 'plan.dwg')).toEqual({ error: expect.stringMatching(/DWG/) })
    expect(sniff(enc('AutoCAD Binary DXF\r\n\x1a\0'), 'plan.dxf')).toEqual({ error: expect.stringMatching(/binary DXF/) })
    expect(sniff(enc('  0\r\nSECTION\r\n'), 'x')).toBe('dxf-to-kml')
    expect(sniff(enc('<?xml version="1.0"?><kml>'), 'x')).toBe('kml-to-dxf')
    expect(sniff(enc('hello'), 'x.txt')).toEqual({ error: 'Not a KML, KMZ or DXF file.' })
  })
})
