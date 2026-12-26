import { useDeferredValue, useState } from 'react'
import type { Bank } from './bank'
import { filterQuestions } from './filter'
import { LETTERS } from './attempt'

const PAGE = 50

/** Every question in the bank, with its answer, to read through or search. */
export function Browse({ bank, images }: { bank: Bank; images: Record<string, string> }) {
  const [section, setSection] = useState('')
  const [query, setQuery] = useState('')
  const [showAnswers, setShowAnswers] = useState(true)
  const [shown, setShown] = useState(PAGE)
  const deferred = useDeferredValue(query)
  const titles = new Map(bank.sections.map((s) => [s.id, s.title]))
  const list = filterQuestions(bank.questions, { section, query: deferred })
  const visible = list.slice(0, shown)

  return (
    <div className="dtest-browse">
      <div className="dtest-card dtest-filters">
        <label className="dtest-field">
          <span>Topic</span>
          <select value={section} onChange={(e) => { setSection(e.target.value); setShown(PAGE) }}>
            <option value="">All topics ({bank.questions.length})</option>
            {bank.sections.map((s) => (
              <option key={s.id} value={s.id}>{s.title} ({bank.questions.filter((q) => q.section === s.id).length})</option>
            ))}
          </select>
        </label>
        <label className="dtest-field dtest-field-grow">
          <span>Search</span>
          <input type="search" value={query} placeholder="Words, or a question number" onChange={(e) => { setQuery(e.target.value); setShown(PAGE) }} />
        </label>
        <label className="dtest-check">
          <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} /> Show answers
        </label>
      </div>

      <p className="dtest-muted" role="status">
        {list.length === bank.questions.length ? `All ${list.length} questions` : `${list.length} of ${bank.questions.length} questions`}
        {list.length > visible.length ? ` · showing the first ${visible.length}` : ''}
      </p>

      <ol className="dtest-questions">
        {visible.map((q) => (
          <li key={q.id} className="dtest-card dtest-question">
            <p className="dtest-kicker">Question {q.id} · {titles.get(q.section)}</p>
            <p className="dtest-question-text">{q.question}</p>
            {q.image && images[q.image] && (
              <img className="dtest-sign" src={images[q.image]} alt="The traffic sign this question asks about" loading="lazy" />
            )}
            <ul className="dtest-options">
              {q.options.map((text, o) => {
                const right = showAnswers && o === q.answer
                return (
                  <li key={o} className={`dtest-option dtest-option-static ${right ? 'dtest-option-right' : ''}`}>
                    <span className="dtest-letter" aria-hidden>{LETTERS[o]}</span>
                    <span className="dtest-option-text"><span className="dtest-sr">{LETTERS[o]}. </span>{text}</span>
                    {right && (
                      <>
                        <span className="material-symbols-outlined dtest-right-icon" aria-hidden>check_circle</span>
                        <span className="dtest-sr"> (answer)</span>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
            {showAnswers && q.explanation && <p className="dtest-muted">{q.explanation}</p>}
          </li>
        ))}
      </ol>
      {list.length > visible.length && (
        <div className="dtest-actions">
          <button type="button" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - visible.length)} more</button>
          <button type="button" onClick={() => setShown(list.length)}>Show all {list.length}</button>
        </div>
      )}
    </div>
  )
}
