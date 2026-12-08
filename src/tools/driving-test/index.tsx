import { useEffect, useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { CATEGORIES, loadCategory, type CategoryId, type Loaded } from './bank'
import { Browse } from './Browse'
import { drawExam } from './exam'
import { Overview } from './Overview'
import { newAttempt, type Attempt, type ExamStyle } from './attempt'
import { Paper } from './Paper'
import { Flashcards } from './Flashcards'
import { Results } from './Results'
import './driving-test.css'

type Mode = 'exam' | 'browse'

const MODES: { id: Mode; label: string }[] = [
  { id: 'exam', label: 'Practice exam' },
  { id: 'browse', label: 'Browse questions' },
]

function readFragment(hash: string): { category: CategoryId; mode: Mode } {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const c = params.get('c')
  return {
    category: CATEGORIES.some((x) => x.id === c) ? (c as CategoryId) : CATEGORIES[0].id,
    mode: params.get('m') === 'browse' ? 'browse' : 'exam',
  }
}

function writeFragment(category: CategoryId, mode: Mode): string {
  return `#c=${category}${mode === 'browse' ? '&m=browse' : ''}`
}

type Phase = { kind: 'overview' } | { kind: 'exam'; attempt: Attempt } | { kind: 'done'; attempt: Attempt }

export default function DrivingTestTool() {
  const [{ category, mode }, setView] = useState(() => readFragment(window.location.hash))
  const [loaded, setLoaded] = useState<{ id: CategoryId; data: Loaded } | { id: CategoryId; error: string } | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'overview' })

  useEffect(() => {
    const onHash = () => {
      setView(readFragment(window.location.hash))
      setPhase({ kind: 'overview' })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const fragment = writeFragment(category, mode)
    if (window.location.hash !== fragment) window.history.replaceState(window.history.state, '', fragment)
  }, [category, mode])

  useEffect(() => {
    let live = true
    loadCategory(category).then(
      (data) => live && setLoaded({ id: category, data }),
      (e: unknown) => live && setLoaded({ id: category, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => { live = false }
  }, [category])

  // A new screen starts at its top.
  useEffect(() => { window.scrollTo(0, 0) }, [phase.kind, mode])

  const current = loaded?.id === category ? loaded : null
  const inExam = mode === 'exam' && phase.kind === 'exam'
  const lockedTitle = 'Submit or leave the exam first'

  const start = (style: ExamStyle) => {
    if (current && 'data' in current) setPhase({ kind: 'exam', attempt: newAttempt(style, drawExam(current.data.bank)) })
  }
  const show = (next: { category?: CategoryId; mode?: Mode }) => {
    setView({ category: next.category ?? category, mode: next.mode ?? mode })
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
                title={inExam && category !== c.id ? lockedTitle : undefined}
                onClick={() => show({ category: c.id })}
              >
                {c.label}
              </button>
            ))}
          </div>
        }
      />

      <main id="main-content" className="dtest-main">
        <div className="dtest-modes" role="tablist" aria-label="Mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={mode === m.id}
              className={mode === m.id ? 'on' : ''}
              disabled={inExam && mode !== m.id}
              title={inExam && mode !== m.id ? lockedTitle : undefined}
              onClick={() => show({ mode: m.id })}
            >
              {m.label}
            </button>
          ))}
          {inExam && <button type="button" className="dtest-leave" onClick={() => setPhase({ kind: 'overview' })}>Leave exam</button>}
        </div>

        {!current ? (
          <p className="dtest-muted" role="status">Loading the question bank…</p>
        ) : 'error' in current ? (
          <p className="dtest-error" role="alert">{current.error}</p>
        ) : mode === 'browse' ? (
          <Browse bank={current.data.bank} images={current.data.images} />
        ) : phase.kind === 'exam' && phase.attempt.style === 'instant' ? (
          <Flashcards
            bank={current.data.bank}
            images={current.data.images}
            attempt={phase.attempt}
            onChange={(attempt) => setPhase({ kind: 'exam', attempt })}
            onFinish={(attempt) => setPhase({ kind: 'done', attempt: { ...attempt, finishedAt: Date.now() } })}
          />
        ) : phase.kind === 'exam' ? (
          <Paper
            bank={current.data.bank}
            images={current.data.images}
            attempt={phase.attempt}
            onChange={(attempt) => setPhase({ kind: 'exam', attempt })}
            onSubmit={(attempt) => setPhase({ kind: 'done', attempt: { ...attempt, finishedAt: Date.now() } })}
          />
        ) : phase.kind === 'done' ? (
          <Results
            bank={current.data.bank}
            images={current.data.images}
            attempt={phase.attempt}
            onRetake={() => start(phase.attempt.style)}
            onOverview={() => setPhase({ kind: 'overview' })}
          />
        ) : (
          <Overview bank={current.data.bank} onStart={start} onBrowse={() => show({ mode: 'browse' })} />
        )}
      </main>
    </div>
  )
}
