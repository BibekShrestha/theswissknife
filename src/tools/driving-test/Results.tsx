import { useEffect, useRef, useState } from 'react'
import type { Bank } from './bank'
import { scoreExam } from './exam'
import { clock, countedAnswers, LETTERS, type Attempt } from './attempt'

interface Props {
  bank: Bank
  images: Record<string, string>
  attempt: Attempt
  onRetake: () => void
  onOverview: () => void
}

export function Results({ bank, images, attempt, onRetake, onOverview }: Props) {
  const answers = countedAnswers(attempt)
  const score = scoreExam(attempt.exam, answers, bank)
  const [mistakesOnly, setMistakesOnly] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { headingRef.current?.focus() }, [])
  const taken = (attempt.finishedAt ?? Date.now()) - attempt.startedAt
  const rows = attempt.exam.map((q, i) => ({ q, i, picked: answers[i] })).filter(({ q, picked }) => !mistakesOnly || picked !== q.answer)

  return (
    <div className="dtest-results">
      <section className="dtest-card" aria-labelledby="dtest-result-title">
        <h2 ref={headingRef} tabIndex={-1} id="dtest-result-title">
          <span className={`dtest-badge ${score.passed ? 'dtest-badge-pass' : 'dtest-badge-fail'}`}>{score.passed ? 'Passed' : 'Not passed'}</span>
          <span className="dtest-score">{score.marks} / {score.total} marks</span>
        </h2>
        <p className="dtest-lead">
          {score.correct} of {score.asked} correct
          {score.answered < score.asked ? ` (${score.asked - score.answered} not answered)` : ''}. The pass mark is {score.passMarks};
          {' '}time taken {clock(taken)} of the real exam’s {bank.exam.durationMinutes} minutes.
        </p>
        <table className="dtest-table">
          <thead>
            <tr><th scope="col">Topic</th><th scope="col">Correct</th><th scope="col">Marks</th></tr>
          </thead>
          <tbody>
            {score.sections.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.title}</th>
                <td>{s.correct} / {s.asked}</td>
                <td>{s.marks} / {s.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dtest-actions">
          <button type="button" className="dtest-primary" onClick={onRetake}>
            <span className="material-symbols-outlined" aria-hidden>refresh</span> New random exam
          </button>
          <button type="button" onClick={onOverview}>Back to the overview</button>
        </div>
      </section>

      <section className="dtest-card" aria-labelledby="dtest-review-title">
        <div className="dtest-review-head">
          <h2 id="dtest-review-title">Review</h2>
          <label className="dtest-check">
            <input type="checkbox" checked={mistakesOnly} onChange={(e) => setMistakesOnly(e.target.checked)} /> Only mistakes
          </label>
        </div>
        {rows.length === 0 && <p className="dtest-muted">No mistakes — every answer was right.</p>}
        <ol className="dtest-review">
          {rows.map(({ q, i, picked }) => {
            const right = picked === q.answer
            return (
              <li key={q.id} className={right ? 'dtest-review-right' : 'dtest-review-wrong'}>
                <p className="dtest-kicker">
                  <span className="material-symbols-outlined" aria-hidden>{right ? 'check_circle' : 'cancel'}</span>
                  Question {i + 1} · {q.sectionTitle} · {right ? 'correct' : picked === null ? 'not answered' : 'wrong'}
                </p>
                <p className="dtest-review-q">{q.question}</p>
                {q.image && images[q.image] && <img className="dtest-sign dtest-sign-small" src={images[q.image]} alt="The traffic sign this question asks about" />}
                {!right && picked !== null && (
                  <p className="dtest-review-a">Your answer: {LETTERS[picked]}. {q.options[picked]}</p>
                )}
                <p className="dtest-review-a">Correct answer: {LETTERS[q.answer]}. {q.options[q.answer]}</p>
                {q.explanation && <p className="dtest-muted">{q.explanation}</p>}
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
