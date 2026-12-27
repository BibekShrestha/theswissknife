import { useEffect, useState, type Ref } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  /** The value that what is being typed will apply as; null when nothing usable is typed. */
  onDraft?: (value: number | null) => void
  ariaLabel?: string
  inputRef?: Ref<HTMLInputElement>
}

/**
 * A number box that keeps what is typed, so it can be emptied and retyped.
 * The limits apply on Enter or on leaving it; an empty box goes back to the last value.
 */
export function NumberField({ label, value, min, max, onChange, onDraft, ariaLabel, inputRef }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [value])

  const limited = (text: string) => {
    const typed = Math.round(Number(text))
    return text.trim() === '' || !Number.isFinite(typed) ? null : Math.min(max, Math.max(min, typed))
  }
  const apply = (text: string) => {
    setDraft(null)
    onDraft?.(null)
    const next = limited(text)
    if (next !== null && next !== value) onChange(next)
  }

  return (
    <label className="qr-field qr-narrow">
      <span>{label}</span>
      <input
        ref={inputRef}
        type="number"
        min={min}
        max={max}
        value={draft ?? String(value)}
        aria-label={ariaLabel}
        onChange={(e) => {
          // Arrow keys and the spinner make whole steps, not half-typed text.
          const { inputType } = e.nativeEvent as InputEvent
          if (!inputType || inputType === 'insertReplacementText') apply(e.target.value)
          else {
            setDraft(e.target.value)
            onDraft?.(limited(e.target.value))
          }
        }}
        onBlur={() => draft !== null && apply(draft)}
        onKeyDown={(e) => e.key === 'Enter' && apply(e.currentTarget.value)}
      />
    </label>
  )
}
