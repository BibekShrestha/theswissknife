import { useEffect, useState } from 'react'

/**
 * A pixel field that keeps what is typed as it is typed, so it can be emptied
 * and retyped. The value goes to `onChange` — which applies the crop's limits —
 * on Enter or on leaving the field; an empty field goes back to the last value.
 */
export function NumberField({
  label,
  value,
  min = 1,
  onChange,
}: {
  label: string
  value: number
  min?: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  // The box was dragged or refitted meanwhile: show where it is now.
  useEffect(() => setDraft(null), [value])

  const apply = (text: string) => {
    setDraft(null)
    const next = Math.round(Number(text))
    if (text.trim() !== '' && Number.isFinite(next) && next !== value) onChange(next)
  }

  return (
    <label className="image-field image-field-inline">
      <span>{label}</span>
      <span className="image-suffix">
        <input
          type="number"
          min={min}
          step={1}
          value={draft ?? String(value)}
          onChange={(event) => {
            // Arrow keys and the spinner make whole steps, not half-typed text.
            const { inputType } = event.nativeEvent as InputEvent
            if (!inputType || inputType === 'insertReplacementText') apply(event.target.value)
            else setDraft(event.target.value)
          }}
          onBlur={() => draft !== null && apply(draft)}
          onKeyDown={(event) => event.key === 'Enter' && apply(event.currentTarget.value)}
        />
        px
      </span>
    </label>
  )
}
