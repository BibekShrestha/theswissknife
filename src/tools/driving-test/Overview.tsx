import type { ExamStyle } from './attempt'
import { questionCount, totalMarks, type Bank } from './bank'

interface Props {
  bank: Bank
  onStart: (style: ExamStyle) => void
  onBrowse: () => void
}

export function Overview({ bank, onStart, onBrowse }: Props) {
  const asked = questionCount(bank)
  const total = totalMarks(bank)
  const inBank = (id: string) => bank.questions.filter((q) => q.section === id).length
  const explained = bank.questions.some((q) => q.explanation)

  return (
    <div className="dtest-overview">
      <section className="dtest-card" aria-labelledby="dtest-overview-title">
        <h2 id="dtest-overview-title">{bank.title} written exam</h2>
        <p className="dtest-muted">{bank.vehicles}</p>
        <dl className="dtest-facts">
          <div><dt>Questions</dt><dd>{asked}</dd></div>
          <div><dt>Marks</dt><dd>{total}</dd></div>
          <div><dt>Pass mark</dt><dd>{bank.exam.passMarks}</dd></div>
          <div><dt>Real exam</dt><dd>{bank.exam.durationMinutes} min</dd></div>
        </dl>
        <p className="dtest-lead">
          Every practice paper is drawn at random from the {bank.questions.length} official questions, taking from each topic
          exactly as many as the weightage table says. Pick how you want to take it:
        </p>
        <div className="dtest-styles">
          <div className="dtest-style">
            <h3>Real exam</h3>
            <p>All {asked} questions on one page, like the office’s paper. Nothing is marked until you submit; then you get your marks, a pass or fail, and every answer to review.</p>
            <button type="button" className="dtest-primary" onClick={() => onStart('real')}>Start the real exam</button>
          </div>
          <div className="dtest-style">
            <h3>Flashcards</h3>
            <p>The same {asked} questions as a deck of cards. Tap an answer and the card turns over to show whether you were right and the correct answer; keep a streak going, and see your result at the end.</p>
            <button type="button" className="dtest-primary" onClick={() => onStart('instant')}>Start the flashcards</button>
          </div>
        </div>
        <div className="dtest-actions">
          <button type="button" onClick={onBrowse}>Browse all {bank.questions.length} questions</button>
        </div>
      </section>

      <section className="dtest-card" aria-labelledby="dtest-weight-title">
        <h2 id="dtest-weight-title">Weightage</h2>
        <table className="dtest-table">
          <thead>
            <tr><th scope="col">Topic</th><th scope="col">In the bank</th><th scope="col">Per exam</th><th scope="col">Marks each</th><th scope="col">Marks</th></tr>
          </thead>
          <tbody>
            {bank.sections.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.title}</th>
                <td>{inBank(s.id)}</td>
                <td>{s.questions}</td>
                <td>{s.marks}</td>
                <td>{s.questions * s.marks}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">Total</th><td>{bank.questions.length}</td><td>{asked}</td><td /><td>{total}</td></tr>
          </tfoot>
        </table>
      </section>

      <p className="dtest-source">
        Questions, answers, weightage and the {bank.exam.passMarks}-mark pass rule come from “{bank.source.title}”, published by
        the {bank.source.publisher} (<a href={bank.source.url} target="_blank" rel="noreferrer">PDF</a>). Answers are the ones the
        collection ticks{explained ? '' : '; it gives no explanations, so none are shown'}. Options keep the collection’s order,
        because answers such as “Both A and B” refer to it. This is practice only — the transport office sets the real paper.
      </p>
    </div>
  )
}
