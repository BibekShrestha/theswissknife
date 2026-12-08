import { useEffect, useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { CATEGORIES, loadCategory, type CategoryId, type Loaded } from './bank'
import { drawExam, type ExamQuestion } from './exam'
import { Overview } from './Overview'
import { Quiz, type Attempt } from './Quiz'
import { Results } from './Results'
import './driving-test.css'

function readCategory(hash: string): CategoryId {
  const c = new URLSearchParams(hash.replace(/^#/, '')).get('c')
  return CATEGORIES.some((x) => x.id === c) ? (c as CategoryId) : 'b'
}

type Phase = { kind: 'overview' } | { kind: 'exam'; attempt: Attempt } | { kind: 'done'; attempt: Attempt }

function newAttempt(exam: ExamQuestion[]): Attempt {
  return { exam, picks: exam.map(() => null), checked: exam.map(() => false), index: 0, startedAt: Date.now() }
}

export default function DrivingTestTool() {
  const [category, setCategory] = useState<CategoryId>(() => readCategory(window.location.hash))
  const [loaded, setLoaded] = useState<{ id: CategoryId; data: Loaded } | { id: CategoryId; error: string } | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'overview' })

  useEffect(() => {
    const onHash = () => {
      setCategory(readCategory(window.location.hash))
      setPhase({ kind: 'overview' })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const fragment = `#c=${category}`
    if (window.location.hash !== fragment) window.history.replaceState(window.history.state, '', fragment)
    let live = true
    loadCategory(category).then(
      (data) => live && setLoaded({ id: category, data }),
      (e: unknown) => live && setLoaded({ id: category, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => { live = false }
  }, [category])

  const current = loaded?.id === category ? loaded : null
  const inExam = phase.kind === 'exam'

  const start = () => {
    if (current && 'data' in current) setPhase({ kind: 'exam', attempt: newAttempt(drawExam(current.data.bank)) })
  }
  const pickCategory = (id: CategoryId) => {
    setCategory(id)
    setPhase({ kind: 'overview' })
  }

  return (
    <div className="dtest-app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">DL</span> Driving license exam</>}
        localLabel="Nepal · 2082/83"
        beforeSwitcher={
          <div className="dtest-tabs" role="tablist" aria-label="License category">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={category === c.id}
                className={category === c.id ? 'on' : ''}
                disabled={inExam && category !== c.id}
                title={inExam && category !== c.id ? 'End the exam to switch category' : undefined}
                onClick={() => pickCategory(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        }
      />

      <main id="main-content" className="dtest-main">
        {!current ? (
          <p className="dtest-muted" role="status">Loading the question bank…</p>
        ) : 'error' in current ? (
          <p className="dtest-error" role="alert">{current.error}</p>
        ) : phase.kind === 'exam' ? (
          <Quiz
            bank={current.data.bank}
            images={current.data.images}
            attempt={phase.attempt}
            onChange={(attempt) => setPhase({ kind: 'exam', attempt })}
            onFinish={(attempt) => setPhase({ kind: 'done', attempt: { ...attempt, finishedAt: Date.now() } })}
          />
        ) : phase.kind === 'done' ? (
          <Results
            bank={current.data.bank}
            images={current.data.images}
            attempt={phase.attempt}
            onRetake={start}
            onOverview={() => setPhase({ kind: 'overview' })}
          />
        ) : (
          <Overview bank={current.data.bank} onStart={start} />
        )}
      </main>
    </div>
  )
}
