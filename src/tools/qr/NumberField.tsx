import { useEffect, useState, type Ref } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  ariaLabel?: string
  inputRef?: Ref<HTMLInputElement>
}

/**
 * A number box that keeps what is typed, so it can be emptied and retyped.
 * The limits apply on Enter or on leaving it; an empty box goes back to the last value.
 */
export function NumberField({ label, value, min, max, onChange, ariaLabel, inputRef }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [value])

  const apply = (text: string) => {
    setDraft(null)
    const typed = Math.round(Number(text))
    if (text.trim() === '' || !Number.isFinite(typed)) return
    const next = Math.min(max, Math.max(min, typed))
    if (next !== value) onChange(next)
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
          else setDraft(e.target.value)
        }}
        onBlur={() => draft !== null && apply(draft)}
        onKeyDown={(e) => e.key === 'Enter' && apply(e.currentTarget.value)}
      />
    </label>
  )
}
