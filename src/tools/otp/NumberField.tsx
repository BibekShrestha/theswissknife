interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  /** What is being typed, held by the caller; null when the field shows `value`. */
  draft: string | null
  onDraft: (draft: string | null) => void
}

/** The value a typed text stands for once the limits apply, or null when it is empty or not a number. */
export function limited(text: string, min: number, max: number): number | null {
  const n = Math.round(Number(text))
  return text.trim() === '' || !Number.isFinite(n) ? null : Math.min(max, Math.max(min, n))
}

/**
 * A number box that keeps what is typed, so it can be emptied and retyped.
 * The limits apply on Enter or on leaving it; an empty box goes back to the last value.
 */
export function NumberField({ label, value, min, max, onChange, draft, onDraft }: NumberFieldProps) {
  const apply = (text: string) => {
    onDraft(null)
    const next = limited(text, min, max)
    if (next !== null && next !== value) onChange(next)
  }
  return (
    <label className="otp-inline">
      <span className="otp-label">{label}</span>
      <input
        type="number" min={min} max={max} value={draft ?? String(value)}
        onChange={(e) => {
          // Arrow keys and the spinner make whole steps, not half-typed text.
          const { inputType } = e.nativeEvent as InputEvent
          if (!inputType || inputType === 'insertReplacementText') apply(e.target.value)
          else onDraft(e.target.value)
        }}
        onBlur={() => draft !== null && apply(draft)}
        onKeyDown={(e) => e.key === 'Enter' && apply(e.currentTarget.value)}
      />
    </label>
  )
}
