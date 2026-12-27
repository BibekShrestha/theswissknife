import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { Toast } from '../../shell/Toast'
import { useToast } from '../../shell/useToast'
import { INSUNITS, sniff, type Direction, type DxfUnit, type Summary } from './convert'
import { CrsError, LONLAT, MUTM_MERIDIANS, mutmMeridianFor, mutmProj, parseProj, UNITS, utmProj, utmZoneFor, WEB_MERCATOR, type MutmMeridian } from './proj/crs'
import { createConvertRunner, type Job, type RunOutcome } from './runner'
import { SAMPLE_KML, SAMPLE_NAME } from './sample'
import './kml.css'

const spawnWorker = () => new Worker(new URL('./kml.worker.ts', import.meta.url), { type: 'module' })

interface LoadedFile {
  id: number
  name: string
  size: number
  bytes: Uint8Array<ArrayBuffer>
  direction: Direction
}

type CrsMode = 'auto' | 'local' | 'utm' | 'mutm' | 'lonlat' | 'webmerc' | 'custom' | 'none'

const CRS_MODES: { id: CrsMode; label: string; kml: boolean; dxf: boolean }[] = [
  { id: 'auto', label: 'UTM — zone from the data', kml: true, dxf: false },
  { id: 'local', label: 'Local grid — true ground distances', kml: true, dxf: false },
  { id: 'none', label: 'Choose…', kml: false, dxf: true },
  { id: 'utm', label: 'UTM — pick the zone', kml: true, dxf: true },
  { id: 'mutm', label: 'Nepal MUTM — 81°, 84° or 87° E', kml: true, dxf: true },
  { id: 'lonlat', label: 'Longitude / latitude (degrees)', kml: true, dxf: true },
  { id: 'webmerc', label: 'Web Mercator (EPSG:3857)', kml: true, dxf: true },
  { id: 'custom', label: 'Other — PROJ string', kml: true, dxf: true },
]

const DIRECTION_LABEL: Record<Direction, string> = { 'kml-to-dxf': 'KML → DXF', 'dxf-to-kml': 'DXF → KML' }

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1024 / 1024).toFixed(1)} MiB`
}

let nextFileId = 0

/** The coordinate system chosen; '' while something still has to be picked. */
function crsString(direction: Direction, mode: CrsMode, zone: string | null, south: boolean, meridian: MutmMeridian | null, custom: string): string {
  switch (mode) {
    case 'auto': return 'utm-auto'
    case 'local': return 'local-tm'
    case 'utm':
      if (zone === null) return direction === 'kml-to-dxf' ? 'utm-auto' : ''
      return validZone(zone) ? utmProj(Number(zone), south) : ''
    case 'mutm':
      if (meridian === null) return direction === 'kml-to-dxf' ? 'mutm-auto' : ''
      return mutmProj(meridian)
    case 'lonlat': return LONLAT
    case 'webmerc': return WEB_MERCATOR
    case 'custom': return custom.trim()
    case 'none': return ''
  }
}

/** '' when the string can't be read. */
function projLabel(proj: string) {
  try { return parseProj(proj).label } catch { return '' }
}

const validZone = (text: string) => /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 60

function Preview({ summary }: { summary: Summary }) {
  const { preview } = summary
  if (!preview.paths.length) return null
  // Strokes keep their screen width whatever the drawing's scale.
  return (
    <figure className="kml-preview">
      <svg viewBox={`-8 -8 ${preview.width + 16} ${preview.height + 16}`} role="img" aria-label="Outline of the converted geometry">
        {preview.paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            className={`kml-preview-${p.kind}`}
            style={{ color: p.color || undefined }}
          />
        ))}
      </svg>
      {preview.partial && <figcaption>Outline shortened — the drawing is too large to show in full.</figcaption>}
    </figure>
  )
}

export default function KmlTool() {
  const [file, setFile] = useState<LoadedFile | null>(null)
  const [dragging, setDragging] = useState(false)
  const [mode, setMode] = useState<CrsMode>('auto')
  // null until the user sets one: a KML then uses the zone of its data, and a
  // DXF, which can't say where it is, waits.
  const [zone, setZone] = useState<string | null>(null)
  const [south, setSouth] = useState(false)
  const [meridian, setMeridian] = useState<MutmMeridian | null>(null)
  const [dataAt, setDataAt] = useState<{ lon: number; lat: number } | null>(null)
  const [custom, setCustom] = useState('')
  /** The PROJ string is the open file's own comment, not the user's pick, so it says nothing about the next file. */
  const [crsFromFile, setCrsFromFile] = useState(false)
  const [units, setUnits] = useState('auto')
  const [dxfUnits, setDxfUnits] = useState<DxfUnit>('crs')
  const [altitude, setAltitude] = useState(false)
  const [labels, setLabels] = useState(true)
  const [folders, setFolders] = useState(true)
  const [polygons, setPolygons] = useState(true)
  const [texts, setTexts] = useState(true)
  const [includeHidden, setIncludeHidden] = useState(false)
  const [kmz, setKmz] = useState(false)
  const [outcome, setOutcome] = useState<{ key: string; value: RunOutcome } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const runner = useRef<ReturnType<typeof createConvertRunner> | null>(null)
  const { toast, showToast } = useToast()

  useEffect(() => {
    runner.current = createConvertRunner(spawnWorker)
    return () => runner.current?.dispose()
  }, [])

  const direction = file?.direction ?? 'kml-to-dxf'
  const deferredCustom = useDeferredValue(custom)
  const crs = crsString(direction, mode, zone, south, meridian, mode === 'custom' ? deferredCustom : custom)
  const fromData = direction === 'kml-to-dxf' ? dataAt : null
  const shownZone = zone ?? (fromData ? String(utmZoneFor(fromData.lon, fromData.lat)) : '')
  const shownSouth = zone === null && fromData ? fromData.lat < 0 : south
  const shownMeridian = meridian ?? (fromData ? mutmMeridianFor(fromData.lon) : null)
  const crsCheck = useMemo(() => {
    if (!crs || crs === 'utm-auto' || crs === 'mutm-auto' || crs === 'local-tm') return { error: '', label: '', unitLabel: crs ? 'metres' : '' }
    try {
      const parsed = parseProj(crs)
      return { error: '', label: parsed.label, unitLabel: parsed.unitLabel }
    } catch (error) {
      return { error: error instanceof CrsError ? error.message : String(error), label: '', unitLabel: '' }
    }
  }, [crs])

  // An empty field is a prompt, not an error; KML can't be projected without a grid.
  const waitingFor = crs || mode === 'none' ? '' : mode === 'utm' ? 'Enter a UTM zone from 1 to 60' : mode === 'mutm' ? 'Pick the MUTM central meridian' : 'Paste a PROJ string'
  const job: Job | null = useMemo(() => {
    if (!file || crsCheck.error || (waitingFor && file.direction === 'kml-to-dxf')) return null
    return file.direction === 'kml-to-dxf'
      ? { direction: 'kml-to-dxf', options: { crs, units: dxfUnits, altitude, labels, folders } }
      : { direction: 'dxf-to-kml', options: { crs, units, altitude, polygons, texts, includeHidden, kmz } }
  }, [file, crs, crsCheck.error, waitingFor, altitude, labels, folders, units, dxfUnits, polygons, texts, includeHidden, kmz])
  const jobKey = file && job ? `${file.id}|${JSON.stringify(job)}` : ''

  useEffect(() => {
    if (!file || !job || !runner.current) return
    let cancelled = false
    void runner.current.run(file.id, file.name, file.bytes, job).then((value) => {
      if (!cancelled) setOutcome({ key: jobKey, value })
    })
    return () => { cancelled = true }
  }, [file, job, jobKey])

  const current = outcome?.key === jobKey ? outcome.value : null
  const busy = Boolean(file && job && !current)
  const result = current && 'result' in current ? current.result : null
  const summary = result?.ok ? result.summary : null

  const applyFileCrs = (proj: string) => {
    setMode('custom')
    setCustom(proj)
    setCrsFromFile(true)
  }

  // A CRS comment this tool wrote is trusted outright; a degrees guess waits for a click.
  const fileCrs = summary?.suggestion && summary.suggestion.proj !== LONLAT ? summary.suggestion.proj : ''
  useEffect(() => {
    if (mode === 'none' && summary?.needsCrs && fileCrs) applyFileCrs(fileCrs)
  }, [summary, mode, fileCrs])
  // With a grid already picked, a file that names another one is pointed out instead.
  const otherCrs = fileCrs && crs && crs !== fileCrs ? projLabel(fileCrs) : ''

  useEffect(() => {
    if (summary?.center) setDataAt(summary.center)
  }, [summary])

  const resetZone = () => { setZone(null); setSouth(false); setMeridian(null) }

  const load = (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    const kind = sniff(bytes, name)
    if (typeof kind !== 'string') { showToast(kind.error); return }
    setFile({ id: ++nextFileId, name, size: bytes.length, bytes, direction: kind })
    setOutcome(null)
    setDataAt(null)
    // Files of one kind opened one after another keep the zone picked for them.
    const keepZone = !file || file.direction === kind
    if (!keepZone) resetZone()
    if (kind === 'dxf-to-kml') {
      const unset = crsFromFile || (mode === 'utm' ? !(keepZone && zone) : mode === 'mutm' ? !(keepZone && meridian) : mode === 'custom' ? !custom.trim() : mode === 'auto' || mode === 'local')
      if (unset) setMode('none')
      setUnits('auto')
    } else {
      setMode((m) => (m === 'none' || crsFromFile ? 'auto' : m))
    }
    if (crsFromFile) { setCustom(''); setCrsFromFile(false) }
  }

  const openFile = async (picked: File | undefined) => {
    if (!picked) return
    try {
      load(picked.name, new Uint8Array(await picked.arrayBuffer()))
    } catch (error) {
      showToast(`Could not read the file: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const drop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragging(false)
    void openFile(event.dataTransfer.files[0])
  }

  const loadSample = () => load(SAMPLE_NAME, new TextEncoder().encode(SAMPLE_KML))

  const download = () => {
    const output = summary?.output
    if (!output) return
    const url = URL.createObjectURL(new Blob([output.data], { type: output.mime }))
    const link = document.createElement('a')
    link.href = url
    link.download = output.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const fileUnits = summary?.insunits !== undefined ? INSUNITS[summary.insunits] : undefined
  const landsAt = summary?.output && summary.facts.find(([k]) => k === 'Area (lat, lon)')?.[1]
  const modes = CRS_MODES.filter((m) => (direction === 'kml-to-dxf' ? m.kml : m.dxf))

  return (
    <div className="kml-app" onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false) }} onDrop={drop}>
      <ToolHeader
        brand={<><span className="material-symbols-outlined" aria-hidden>map</span> KML ⇄ DXF</>}
        localLabel="local conversion"
      >
        <button onClick={loadSample} aria-label="Load the sample KML" title="Load the sample KML"><span className="material-symbols-outlined" aria-hidden>auto_fix_high</span></button>
      </ToolHeader>

      <main id="main-content" className="kml-main">
        <section className="kml-settings" aria-label="Conversion settings">
          <article className="kml-pane">
            <header><span className="kml-step">01</span><h2>File</h2>{file && <span className="kml-badge">{DIRECTION_LABEL[file.direction]}</span>}</header>
            <div className={`kml-drop${dragging ? ' dragging' : ''}`}>
              {file ? (
                <div className="kml-file">
                  <span className="material-symbols-outlined" aria-hidden>description</span>
                  <div>
                    <strong>{file.name}</strong>
                    <span>{formatBytes(file.size)} · read in this browser, not uploaded</span>
                  </div>
                  <button onClick={() => fileRef.current?.click()}>Change</button>
                  <button onClick={() => { setFile(null); setOutcome(null); setDataAt(null); resetZone() }} aria-label="Close file" title="Close file"><span className="material-symbols-outlined" aria-hidden>close</span></button>
                </div>
              ) : (
                <div className="kml-empty">
                  <span className="material-symbols-outlined" aria-hidden>upload_file</span>
                  <p>Drop a Google Earth <b>.kml</b> / <b>.kmz</b> or an AutoCAD <b>.dxf</b> here</p>
                  <div>
                    <button className="kml-primary" onClick={() => fileRef.current?.click()}>Choose file</button>
                    <button onClick={loadSample}>Try a sample</button>
                  </div>
                  <p className="kml-hint">DWG files can’t be read in a browser — save them as DXF from AutoCAD first.</p>
                </div>
              )}
              <input ref={fileRef} type="file" accept=".kml,.kmz,.dxf" hidden onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = '' }} />
            </div>
          </article>

          <article className="kml-pane">
            <header><span className="kml-step">02</span><h2>Coordinate system</h2></header>
            <div className="kml-body">
              <p className="kml-hint">
                {direction === 'kml-to-dxf'
                  ? 'KML is longitude/latitude on WGS84. CAD drawings are flat, so the points are projected into the grid your drawing uses.'
                  : 'The grid the drawing’s coordinates are in. DXF files don’t record it, so it has to be chosen.'}
              </p>
              <label className="kml-field">
                <span>Projection</span>
                <select value={mode} onChange={(event) => { setMode(event.target.value as CrsMode); setCrsFromFile(false) }} aria-label="Projection">
                  {modes.map((m) => <option key={m.id} value={m.id} disabled={m.id === 'none'}>{m.label}</option>)}
                </select>
              </label>
              {mode === 'utm' && (
                <div className="kml-row">
                  <label className="kml-field kml-narrow">
                    <span>Zone</span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={2}
                      aria-label="UTM zone"
                      placeholder="1–60"
                      value={shownZone}
                      aria-invalid={Boolean(zone && !validZone(zone))}
                      onChange={(event) => { setZone(event.target.value.trim()); setSouth(shownSouth) }}
                    />
                  </label>
                  <div className="kml-seg" role="group" aria-label="Hemisphere">
                    <button className={!shownSouth ? 'on' : ''} aria-pressed={!shownSouth} onClick={() => { setZone(shownZone || null); setSouth(false) }}>North</button>
                    <button className={shownSouth ? 'on' : ''} aria-pressed={shownSouth} onClick={() => { setZone(shownZone || null); setSouth(true) }}>South</button>
                  </div>
                </div>
              )}
              {mode === 'mutm' && (
                <div className="kml-field">
                  <span>Central meridian</span>
                  <div className="kml-seg" role="group" aria-label="MUTM central meridian">
                    {MUTM_MERIDIANS.map((m) => (
                      <button key={m} className={shownMeridian === m ? 'on' : ''} aria-pressed={shownMeridian === m} onClick={() => setMeridian(m)}>{m}° E</button>
                    ))}
                  </div>
                  <small>Nepal’s Survey Department grid: Everest 1830, scale 0.9999, moved to WGS84 with EPSG:6208 (accurate to about 0.3 m).</small>
                </div>
              )}
              {mode === 'custom' && (
                <label className="kml-field">
                  <span>PROJ string</span>
                  <textarea value={custom} onChange={(event) => { setCustom(event.target.value); setCrsFromFile(false) }} rows={3} spellCheck={false} aria-label="PROJ string" placeholder="+proj=tmerc +lat_0=0 +lon_0=84 +k=0.9999 +x_0=500000 +y_0=0 +ellps=evrst30 +towgs84=… +units=m" aria-invalid={Boolean(crsCheck.error)} />
                  <small>Supports longlat, utm, tmerc, lcc and merc with +towgs84 datum shifts. epsg.io lists the PROJ string for most EPSG codes (Export → PROJ.4).</small>
                </label>
              )}
              {crsCheck.error && <p className="kml-error" role="alert">{crsCheck.error}</p>}
              {summary?.suggestion && summary.needsCrs && summary.suggestion.proj === LONLAT && (
                <div className="kml-suggest">
                  <p>{summary.suggestion.reason}</p>
                  <button onClick={() => setMode('lonlat')}>Use longitude / latitude</button>
                </div>
              )}
              {otherCrs && (
                <div className="kml-suggest">
                  <p>This file says it was drawn in {otherCrs}, not the grid chosen here.</p>
                  <button onClick={() => applyFileCrs(fileCrs)}>Use the file’s grid</button>
                </div>
              )}
              {(summary?.crs || crsCheck.label) && <p className="kml-crs"><span>Using</span> {summary?.crs?.label ?? crsCheck.label}</p>}
              {direction === 'dxf-to-kml' && landsAt && <p className="kml-crs"><span>Lands at</span> {landsAt} (lat, lon)</p>}
              {direction === 'dxf-to-kml' && mode !== 'lonlat' && (
                <label className="kml-field">
                  <span>Drawing units</span>
                  <select value={units} onChange={(event) => setUnits(event.target.value)} aria-label="Drawing units">
                    <option value="auto">{fileUnits ? `From the file (${UNITS[fileUnits.key].label})` : 'Same as the coordinate system'}</option>
                    {Object.entries(UNITS).map(([key, unit]) => <option key={key} value={key}>{unit.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          </article>

          <article className="kml-pane">
            <header><span className="kml-step">03</span><h2>Options</h2></header>
            <div className="kml-body kml-checks">
              {direction === 'kml-to-dxf' ? (
                <>
                  {crsCheck.unitLabel !== 'degrees' && (
                    <label className="kml-field">
                      <span>DXF units</span>
                      <select value={dxfUnits} onChange={(event) => setDxfUnits(event.target.value as DxfUnit)} aria-label="DXF units">
                        <option value="crs">{`Same as the coordinate system${crsCheck.unitLabel ? ` (${crsCheck.unitLabel})` : ''}`}</option>
                        <option value="m">Metres</option>
                        <option value="ft">Feet</option>
                        <option value="us-ft">US survey feet</option>
                        <option value="mm">Millimetres</option>
                      </select>
                      <small>Written into the file ($INSUNITS, decimal units), so AutoCAD measures in this unit. Pick your drawing’s unit to use the file as is.</small>
                    </label>
                  )}
                  <label><input type="checkbox" checked={folders} onChange={(event) => setFolders(event.target.checked)} /> One layer per folder</label>
                  <label><input type="checkbox" checked={labels} onChange={(event) => setLabels(event.target.checked)} /> Point names as text</label>
                  <label><input type="checkbox" checked={altitude} onChange={(event) => setAltitude(event.target.checked)} /> Altitude as Z (3D polylines)</label>
                </>
              ) : (
                <>
                  <label><input type="checkbox" checked={polygons} onChange={(event) => setPolygons(event.target.checked)} /> Closed shapes as filled polygons</label>
                  <label><input type="checkbox" checked={texts} onChange={(event) => setTexts(event.target.checked)} /> Text as labels</label>
                  <label><input type="checkbox" checked={altitude} onChange={(event) => setAltitude(event.target.checked)} /> Z as altitude (absolute)</label>
                  <label><input type="checkbox" checked={includeHidden} onChange={(event) => setIncludeHidden(event.target.checked)} /> Hidden layers (off or frozen)</label>
                  <div className="kml-seg" role="group" aria-label="Output format">
                    <button className={!kmz ? 'on' : ''} aria-pressed={!kmz} onClick={() => setKmz(false)}>.kml</button>
                    <button className={kmz ? 'on' : ''} aria-pressed={kmz} onClick={() => setKmz(true)}>.kmz</button>
                  </div>
                </>
              )}
            </div>
          </article>
        </section>

        <section className="kml-pane kml-result" aria-label="Result" aria-busy={busy}>
          <header>
            <span className="kml-step">04</span><h2>Result</h2>
            {summary?.output && (
              <button className="kml-primary kml-download" onClick={download}>
                <span className="material-symbols-outlined" aria-hidden>download</span> {summary.output.name} · {formatBytes(summary.output.size)}
              </button>
            )}
          </header>
          <div className="kml-body">
            {!file && <p className="kml-placeholder">Open a file to see its outline, what was converted and the download.</p>}
            {busy && <p className="kml-placeholder" role="status">Converting…</p>}
            {file && crsCheck.error && <p className="kml-placeholder">Fix the coordinate system to convert.</p>}
            {file && waitingFor && file.direction === 'kml-to-dxf' && <p className="kml-placeholder">{waitingFor} to convert.</p>}
            {current && 'stopped' in current && <p className="kml-error" role="alert">Stopped after {current.timeoutMs / 1000} s — the file is too large or too complex to convert here.</p>}
            {result && !result.ok && <p className="kml-error" role="alert">{result.error}</p>}
            {summary && (
              <>
                {summary.needsCrs && <p className="kml-suggest-line" role="status">{waitingFor || 'Choose the drawing’s coordinate system'} to write the KML.</p>}
                <Preview summary={summary} />
                <dl className="kml-facts">
                  {summary.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
                {summary.counts.length > 0 && (
                  <ul className="kml-counts" aria-label="Converted">
                    {summary.counts.map(([k, n]) => <li key={k}><b>{n.toLocaleString('en-US')}</b> {n === 1 || k === k.toUpperCase() ? k : `${k}s`}</li>)}
                  </ul>
                )}
                {summary.notes.length > 0 && (
                  <ul className="kml-notes" aria-label="Notes">
                    {summary.notes.map((note) => (
                      <li key={note.text} className={note.level}>
                        <span className="material-symbols-outlined" aria-hidden>{note.level === 'warn' ? 'warning' : 'info'}</span>
                        <p>{note.text}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </section>
      </main>
      <Toast message={toast} />
    </div>
  )
}
