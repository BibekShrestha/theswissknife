import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Bank } from './bank'
import type { ExamQuestion } from './exam'

export interface Attempt {
  exam: ExamQuestion[]
  /** The option selected for each question (not yet final until checked). */
  picks: (number | null)[]
  /** Checked answers are final and count. */
  checked: boolean[]
  index: number
  startedAt: number
  finishedAt?: number
}

export const LETTERS = 'ABCDEFGH'

/** Answers that count: a pick is final once it has been checked. */
export function finalAnswers(a: Attempt): (number | null)[] {
  return a.picks.map((p, i) => (a.checked[i] ? p : null))
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

interface Props {
  bank: Bank
  images: Record<string, string>
  attempt: Attempt
  onChange: (a: Attempt) => void
  onFinish: (a: Attempt) => void
}

export function Quiz({ bank, images, attempt, onChange, onFinish }: Props) {
  const { exam, picks, checked, index } = attempt
  const q = exam[index]
  const pick = picks[index]
  const isChecked = checked[index]
  const last = index === exam.length - 1
  const headingRef = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const now = useNow()

  const marksSoFar = exam.reduce((sum, x, i) => sum + (checked[i] && picks[i] === x.answer ? x.marks : 0), 0)
  const marksChecked = exam.reduce((sum, x, i) => sum + (checked[i] ? x.marks : 0), 0)
  const done = checked.filter(Boolean).length
  const elapsed = now - attempt.startedAt
  const limit = bank.exam.durationMinutes * 60_000

  useEffect(() => {
    if (moved.current) headingRef.current?.focus()
    moved.current = false
  }, [index])

  const go = (i: number) => {
    moved.current = true
    onChange({ ...attempt, index: i })
  }
  const select = (option: number) => {
    if (isChecked) return
    const next = picks.slice()
    next[index] = option
    onChange({ ...attempt, picks: next })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pick === null || isChecked) return
    const next = checked.slice()
    next[index] = true
    onChange({ ...attempt, checked: next })
  }
  const nextOpen = () => {
    // the next unchecked question after this one, wrapping round
    for (let k = 1; k < exam.length; k++) {
      const i = (index + k) % exam.length
      if (!checked[i]) return i
    }
    return null
  }
  const following = nextOpen()

  return (
    <div className="dtest-quiz">
      <div className="dtest-status">
        <span><strong>{done}</strong> of {exam.length} answered</span>
        <span>Marks <strong>{marksSoFar}</strong>{marksChecked ? ` / ${marksChecked}` : ''}</span>
        <span className={elapsed > limit ? 'dtest-over' : undefined} title={`The real exam lasts ${bank.exam.durationMinutes} minutes`}>
          Time <strong>{clock(elapsed)}</strong> / {clock(limit)}
        </span>
      </div>

      <nav className="dtest-nav" aria-label="Questions">
        {exam.map((x, i) => {
          const state = !checked[i] ? (picks[i] !== null ? 'picked' : 'open') : picks[i] === x.answer ? 'right' : 'wrong'
          const label = { open: 'not answered', picked: 'selected, not checked', right: 'correct', wrong: 'wrong' }[state]
          return (
            <button
              key={x.id}
              type="button"
              className={`dtest-nav-${state}`}
              aria-current={i === index ? 'step' : undefined}
              aria-label={`Question ${i + 1}, ${label}`}
              onClick={() => go(i)}
            >
              {i + 1}
            </button>
          )
        })}
      </nav>

      <form className="dtest-card dtest-question" onSubmit={submit}>
        <p className="dtest-kicker">Question {index + 1} of {exam.length} · {q.sectionTitle} · {q.marks} marks</p>
        <h2 ref={headingRef} tabIndex={-1} id="dtest-q-title">{q.question}</h2>
        {q.image && images[q.image] && (
          <img className="dtest-sign" src={images[q.image]} alt="The traffic sign this question asks about" />
        )}
        <fieldset className="dtest-options" aria-labelledby="dtest-q-title" disabled={isChecked}>
          {q.options.map((text, o) => {
            const verdict = isChecked && o === q.answer ? 'right' : isChecked && o === pick ? 'wrong' : ''
            return (
              <label key={o} className={`dtest-option ${verdict ? `dtest-option-${verdict}` : ''} ${pick === o ? 'on' : ''}`}>
                <input type="radio" name={`dtest-q-${q.id}`} checked={pick === o} onChange={() => select(o)} />
                <span className="dtest-letter" aria-hidden>{LETTERS[o]}</span>
                <span className="dtest-option-text">
                  <span className="dtest-sr">{LETTERS[o]}. </span>{text}
                </span>
                {verdict === 'right' && <span className="dtest-tag">Correct answer</span>}
                {verdict === 'wrong' && <span className="dtest-tag">Your answer</span>}
              </label>
            )
          })}
        </fieldset>

        <div role="status" className="dtest-feedback-slot">
          {isChecked && (
            pick === q.answer
              ? <p className="dtest-feedback dtest-feedback-right">Correct — {q.marks} marks.</p>
              : <p className="dtest-feedback dtest-feedback-wrong">Not quite. The answer is {LETTERS[q.answer]}: {q.options[q.answer]}.</p>
          )}
        </div>
        {isChecked && q.explanation && (
          <div className="dtest-explain"><h3>Explanation</h3><p>{q.explanation}</p></div>
        )}

        <div className="dtest-actions">
          {!isChecked && <button type="submit" className="dtest-primary" disabled={pick === null}>Check answer</button>}
          {isChecked && following !== null && (
            <button type="button" className="dtest-primary" onClick={() => go(following)}>
              {following === index + 1 ? 'Next question' : `Go to question ${following + 1}`}
            </button>
          )}
          {isChecked && following === null && (
            <button type="button" className="dtest-primary" onClick={() => onFinish(attempt)}>See your result</button>
          )}
          {!isChecked && !last && <button type="button" onClick={() => go(index + 1)}>Skip for now</button>}
          {following !== null && (
            <>
              <span className="spacer" />
              <button type="button" onClick={() => onFinish(attempt)}>End exam now</button>
            </>
          )}
        </div>
        {following !== null && <p className="dtest-muted">Ending now scores unchecked questions as 0 marks.</p>}
      </form>
    </div>
  )
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])
  return now
}
