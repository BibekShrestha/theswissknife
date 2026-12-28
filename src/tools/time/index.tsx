import { useEffect, useState, type ClipboardEvent } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { useDraft } from '../../shell/useDraft'
import { Toast } from '../../shell/Toast'
import { useToast } from '../../shell/useToast'
import {
  formatInZone,
  localInputValue,
  parseIsoInput,
  parseLocalDateTime,
  parseTimestamp,
  preciseIso,
  relativeTime,
  timestampField,
  zoneOptions,
  type ParsedInstant,
  type TimeUnit,
} from './time'
import './time.css'

type SupportedValues = typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const zones = zoneOptions((Intl as SupportedValues).supportedValuesOf?.('timeZone'), localZone)

/** The three inputs and the instant they were last read as. */
interface Fields {
  unit: TimeUnit
  timestamp: string
  iso: string
  localValue: string
  instant: ParsedInstant
  error: string | null
  /** Set from the clock, not by the visitor. */
  clock: boolean
}

function clockFields(unit: TimeUnit): Fields {
  const ms = Date.now()
  const seconds = String(Math.floor(ms / 1000))
  const timestamp = { auto: seconds, s: seconds, ms: String(ms), us: `${ms}000`, ns: `${ms}000000` }[unit]
  return { unit, timestamp, iso: new Date(ms).toISOString(), localValue: localInputValue(ms), instant: parseTimestamp(timestamp, unit).value!, error: null, clock: true }
}

export default function TimeTool() {
  // Fields set from the clock are read from it again on coming back, in the
  // unit they were left in; only an entered time returns as it was.
  const [kept, setKept] = useDraft<Fields | null>('time.fields', null)
  const [fields, setFields] = useState(() => (kept && !kept.clock ? kept : clockFields(kept?.unit ?? 'auto')))
  useEffect(() => setKept(fields), [fields, setKept])
  const { unit, timestamp, iso, localValue, instant, error } = fields
  const edit = (change: Partial<Fields>) => {
    dismissToast()
    setFields({ ...fields, clock: false, ...change })
  }
  const [zone, setZone] = useDraft('time.zone', localZone)
  const [now, setNow] = useState(() => Date.now())
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)
  const [converterZones, setConverterZones] = useDraft<string[]>('time.zones', [localZone !== 'UTC' ? 'UTC' : 'America/New_York'].filter(Boolean))

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  /** What the other fields become once one of them has been read. */
  const synced = (next: ParsedInstant, source: 'timestamp' | 'iso' | 'local'): Partial<Fields> => {
    const change: Partial<Fields> = { error: null }
    if (source !== 'timestamp') {
      // Write the timestamp in a unit that reads it back as the same instant.
      const field = timestampField(next.nanoseconds, unit)
      change.timestamp = field.text
      change.unit = field.unit
      const inferredUnit = parseTimestamp(field.text, field.unit).value?.inferredUnit ?? next.inferredUnit
      next = { ...next, inferredUnit }
    }
    change.instant = next
    if (source !== 'iso') change.iso = preciseIso(next)
    if (source !== 'local') change.localValue = localInputValue(next.milliseconds)
    return change
  }

  /** Choosing a unit enters no time, so the clock's value stays the clock's. */
  const onTimestamp = (raw: string, nextUnit = unit) => {
    const parsed = parseTimestamp(raw, nextUnit)
    edit({ timestamp: raw, unit: nextUnit, clock: fields.clock && raw === timestamp, ...(parsed.error ? { error: parsed.error } : synced(parsed.value!, 'timestamp')) })
  }

  const onIso = (raw: string) => {
    const parsed = parseIsoInput(raw)
    edit({ iso: raw, ...(parsed.error ? { error: parsed.error } : synced(parsed.value!, 'iso')) })
  }

  const onLocal = (raw: string) => {
    const parsed = parseLocalDateTime(raw)
    edit({ localValue: raw, ...(parsed.error ? { error: parsed.error } : synced(parsed.value!, 'local')) })
  }

  const useNow = () => {
    setFields(clockFields('ms'))
    if (!fields.clock) showToast('Set to the current time', { label: 'Undo', run: () => setFields(fields) })
    else dismissToast()
  }

  const pasteOverClock = (event: ClipboardEvent<HTMLInputElement>) => { if (fields.clock) event.currentTarget.select() }

  const addZone = (item: string) => {
    if (!converterZones.includes(item)) setConverterZones([...converterZones, item])
  }
  const removeZone = (item: string) => {
    setConverterZones(converterZones.filter((z) => z !== item))
  }

  const outputs = [
    ['UTC / ISO-8601', preciseIso(instant)],
    ['Local time', new Date(instant.milliseconds).toString()],
    [zone, formatInZone(instant.milliseconds, zone)],
    ['Relative', relativeTime(instant.milliseconds, now)],
  ] as const

  return (
    <div className="time-app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">UTC</span> Unix time</>}
        localLabel={`browser clock · ${localZone}`}
      >
        <button onClick={useNow}>Use now</button>
      </ToolHeader>

      <main id="main-content" className="time-main">
        <section className="time-now" aria-label="Current time">
          <span>Right now</span>
          <strong>{Math.floor(now / 1000)}</strong>
          <code>{new Date(now).toISOString()}</code>
          <button className="time-now-copy" onClick={() => void copy(String(Math.floor(now / 1000)), 'Epoch')} aria-label="Copy epoch time"><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
        </section>

        <section className="time-inputs">
          <label className="time-field">
            <span><b>01</b> Unix timestamp</span>
            <div className="time-timestamp-row">
              <input className="mono" value={timestamp} onChange={(event) => onTimestamp(event.target.value)} onPaste={pasteOverClock} inputMode="decimal" spellCheck={false} />
              <select value={unit} onChange={(event) => onTimestamp(timestamp, event.target.value as TimeUnit)} aria-label="Timestamp unit">
                <option value="auto">Auto</option><option value="s">seconds</option><option value="ms">milliseconds</option><option value="us">microseconds</option><option value="ns">nanoseconds</option>
              </select>
            </div>
            <small>{unit === 'auto' ? `Detected ${instant.inferredUnit}` : `Reading as ${unit}`}</small>
          </label>

          <label className="time-field">
            <span><b>02</b> ISO 8601</span>
            <input className="mono" value={iso} onChange={(event) => onIso(event.target.value)} onPaste={pasteOverClock} spellCheck={false} />
            <small>{parseIsoInput(iso).value?.localAssumed ? `No offset — read in your browser time zone (${localZone}); a date alone is local midnight.` : 'Explicit offset or UTC.'}</small>
          </label>

          <label className="time-field">
            <span><b>03</b> Browser-local date & time</span>
            <input type="datetime-local" step="0.001" value={localValue} onChange={(event) => onLocal(event.target.value)} />
            <small>{localZone}</small>
          </label>
        </section>

        {error && <div className="time-error" role="alert">{error}</div>}

        <section className="time-output-grid" aria-label="Converted times">
          <div className="time-zone-control">
            <label htmlFor="time-zone">Display timezone</label>
            <select id="time-zone" value={zone} onChange={(event) => setZone(event.target.value)}>
              {zones.map((item) => <option key={item}>{item}</option>)}
            </select>
          </div>
          {outputs.map(([label, value]) => (
            <article className="time-output" key={label}>
              <span>{label}</span>
              <code>{value}</code>
              <button onClick={() => void copy(value, label)} aria-label={`Copy ${label}`}><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
            </article>
          ))}
        </section>

        <section className="time-converter" aria-label="Timezone converter">
          <header className="time-converter-header">
            <span className="time-converter-title">Timezone converter</span>
            <label className="time-converter-add">
              <span>Add zone</span>
              <select
                value=""
                onChange={(event) => { const val = event.target.value; if (val) addZone(val); event.target.value = '' }}
                aria-label="Add a timezone"
              >
                <option value="" disabled>Select a zone</option>
                {zones.filter((z) => !converterZones.includes(z)).map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
          </header>
          <div className="time-converter-grid">
            {converterZones.map((item) => (
              <article className="time-converter-zone" key={item}>
                <span className="time-converter-zone-name">{item}</span>
                <time className="time-converter-zone-time">{formatInZone(instant.milliseconds, item)}</time>
                <button className="time-converter-zone-remove" onClick={() => removeZone(item)} aria-label={`Remove ${item}`}><span className="material-symbols-outlined" aria-hidden>close</span></button>
              </article>
            ))}
          </div>
        </section>
      </main>
      <Toast message={toast} />
    </div>
  )
}
