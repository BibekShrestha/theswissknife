import { useEffect, useId, useState } from 'react'
import { adToDay, bsToDay, dayToAd, dayToBs, FIRST_DAY, inRange, isoDate, LAST_DAY, today } from './calendar'
import { parseBs } from './parse'

const AD_MIN = isoDate(dayToAd(FIRST_DAY))
const AD_MAX = isoDate(dayToAd(LAST_DAY))

const RANGE_ERROR = `Only ${AD_MIN} to ${AD_MAX} AD (2000–2083 BS) is covered.`

const bsText = (n: number) => isoDate(dayToBs(n)!)
const adText = (n: number) => isoDate(dayToAd(n))

interface Props {
  label: string
  /** A day number inside the table. */
  value: number
  onChange: (day: number) => void
  /** Told false while the text in either box is not a covered date, so `value` is an older one. */
  onValid: (valid: boolean) => void
}

/** One date, typed as BS or typed or picked as AD; either side updates the other. */
export function DateField({ label, value, onChange, onValid }: Props) {
  const id = useId()
  const [bsDraft, setBsDraft] = useState(() => bsText(value))
  // A date input reports every step of a typed year (0001, 0019, 0199, 1995)
  // and '' for an unfinished date, so what it holds is kept apart from `value`.
  const [adDraft, setAdDraft] = useState(() => adText(value))
  const [adLeft, setAdLeft] = useState(false)
  const [todayError, setTodayError] = useState('')

  /** Both boxes show `day`; BS text that already means it stays as typed. */
  const show = (day: number) => {
    setBsDraft((text) => {
      const p = parseBs(text)
      return p.ok && bsToDay(p.date) === day ? text : bsText(day)
    })
    setAdDraft(adText(day))
    setTodayError('')
  }
  const pick = (day: number) => {
    show(day)
    onChange(day)
  }

  // A change from outside (the calendar, Swap, a link) rewrites both boxes.
  useEffect(() => show(value), [value])

  const parsed = parseBs(bsDraft)
  const ad = readAd(adDraft)
  const valid = parsed.ok && ad.day !== null
  useEffect(() => onValid(valid), [valid, onValid])

  const onBs = (text: string) => {
    setBsDraft(text)
    setTodayError('')
    const p = parseBs(text)
    // parseBs only returns dates the table holds.
    if (p.ok) pick(bsToDay(p.date)!)
  }

  const onAd = (text: string) => {
    setAdDraft(text)
    setAdLeft(false)
    setTodayError('')
    const { day } = readAd(text)
    if (day !== null) pick(day)
  }

  const bsError = parsed.ok ? '' : parsed.error
  const adError = ad.day === null && (adLeft || ad.fullYear) ? ad.error : ''
  const error = todayError || bsError || adError
  return (
    <fieldset className="ndate-field">
      <legend className="ndate-label">{label}</legend>
      <div className="ndate-field-row">
        <label className="ndate-input">
          <span>BS</span>
          <input
            value={bsDraft}
            onChange={(event) => onBs(event.target.value)}
            // A date pasted next to the one already here would never read as a date.
            onPaste={(event) => { if (parseBs(event.clipboardData.getData('text')).ok) event.currentTarget.select() }}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!parsed.ok}
            aria-describedby={bsError ? `${id}-error` : undefined}
            placeholder="2082-07-08"
          />
        </label>
        <label className="ndate-input">
          <span>AD</span>
          <input
            type="date"
            min={AD_MIN}
            max={AD_MAX}
            value={adDraft}
            onChange={(event) => onAd(event.target.value)}
            onBlur={() => setAdLeft(true)}
            aria-invalid={Boolean(adError)}
            aria-describedby={adError && error === adError ? `${id}-error` : undefined}
          />
        </label>
        <button type="button" onClick={() => { const n = today(); if (inRange(n)) pick(n); else setTodayError('Today is outside 2000–2083 BS.') }}>
          Today
        </button>
      </div>
      {error && <p className="ndate-error" id={`${id}-error`} role="alert">{error}</p>}
    </fieldset>
  )
}

/** The day an AD box holds, or null with the reason. */
function readAd(text: string): { day: number; fullYear: true } | { day: null; fullYear: boolean; error: string } {
  const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return { day: null, fullYear: false, error: 'Enter a full, valid AD date.' }
  const year = Number(m[1])
  const day = adToDay({ year, month: Number(m[2]), day: Number(m[3]) })
  return inRange(day) ? { day, fullYear: true } : { day: null, fullYear: year >= 1000, error: RANGE_ERROR }
}
