import { useEffect, useState, type FormEvent } from 'react'
import type { Bank } from './bank'
import type { ExamQuestion } from './exam'

export interface Attempt {
  exam: ExamQuestion[]
  /** The option chosen for each question, or null. */
  picks: (number | null)[]
  startedAt: number
  finishedAt?: number
}

export const LETTERS = 'ABCDEFGH'

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

interface Props {
  bank: Bank
  images: Record<string, string>
  attempt: Attempt
  onChange: (a: Attempt) => void
  onSubmit: (a: Attempt) => void
}

/** The whole paper at once, like the printed exam: nothing is marked until it is submitted. */
export function Paper({ bank, images, attempt, onChange, onSubmit }: Props) {
  const { exam, picks } = attempt
  const [confirming, setConfirming] = useState(false)
  const now = useNow()
  const answered = picks.filter((p) => p !== null).length
  const open = exam.length - answered
  const elapsed = now - attempt.startedAt
  const limit = bank.exam.durationMinutes * 60_000

  const pick = (i: number, option: number) => {
    const next = picks.slice()
    next[i] = option
    setConfirming(false)
    onChange({ ...attempt, picks: next })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (open > 0 && !confirming) {
      setConfirming(true)
      return
    }
    onSubmit(attempt)
  }
  const jump = (i: number) => {
    const el = document.getElementById(`dtest-q-${i}`)
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    el?.querySelector<HTMLInputElement>('input:checked, input')?.focus({ preventScroll: true })
  }

  return (
    <form className="dtest-paper" onSubmit={submit} aria-label="Exam paper">
      <div className="dtest-bar">
        <span><strong>{answered}</strong> of {exam.length} answered</span>
        <span className={elapsed > limit ? 'dtest-over' : undefined} title={`The real exam lasts ${bank.exam.durationMinutes} minutes`}>
          Time <strong>{clock(elapsed)}</strong> / {clock(limit)}
        </span>
        <nav className="dtest-nav" aria-label="Jump to question">
          {exam.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={picks[i] !== null ? 'dtest-nav-picked' : undefined}
              aria-label={`Question ${i + 1}, ${picks[i] !== null ? 'answered' : 'not answered'}`}
              onClick={() => jump(i)}
            >
              {i + 1}
            </button>
          ))}
        </nav>
      </div>

      <ol className="dtest-questions">
        {exam.map((q, i) => (
          <li key={q.id} id={`dtest-q-${i}`} className="dtest-card dtest-question">
            <fieldset className="dtest-options-set">
              <legend>
                <span className="dtest-kicker">Question {i + 1} · {q.sectionTitle} · {q.marks} marks</span>
                <span className="dtest-question-text">{q.question}</span>
              </legend>
              {q.image && images[q.image] && (
                <img className="dtest-sign" src={images[q.image]} alt="The traffic sign this question asks about" loading="lazy" />
              )}
              <div className="dtest-options">
                {q.options.map((text, o) => (
                  <label key={o} className={`dtest-option ${picks[i] === o ? 'on' : ''}`}>
                    <input type="radio" name={`dtest-q-${q.id}`} checked={picks[i] === o} onChange={() => pick(i, o)} />
                    <span className="dtest-letter" aria-hidden>{LETTERS[o]}</span>
                    <span className="dtest-option-text"><span className="dtest-sr">{LETTERS[o]}. </span>{text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>

      <div className="dtest-card dtest-submit">
        <div role="status">
          {confirming && (
            <p className="dtest-note">
              {open} {open === 1 ? 'question is' : 'questions are'} not answered and will score 0. Submit anyway?
            </p>
          )}
        </div>
        <div className="dtest-actions">
          <button type="submit" className="dtest-primary">{confirming ? 'Submit anyway' : 'Submit and see the result'}</button>
          {confirming && <button type="button" onClick={() => { setConfirming(false); jump(picks.indexOf(null)) }}>Go to the first unanswered</button>}
        </div>
      </div>
    </form>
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
