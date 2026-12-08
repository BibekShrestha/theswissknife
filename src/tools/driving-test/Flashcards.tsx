import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { answerCard, clock, LETTERS, nextOpen, streaks, useNow, type Attempt } from './attempt'
import type { Bank } from './bank'

interface Props {
  bank: Bank
  images: Record<string, string>
  attempt: Attempt
  onChange: (a: Attempt) => void
  onFinish: (a: Attempt) => void
}

const SWIPE_PX = 70

/** Bubbles that rise behind a correct answer: left %, size px, delay ms. */
const BUBBLES: [number, number, number][] = [[8, 14, 0], [20, 22, 120], [34, 10, 60], [48, 18, 200], [61, 12, 40], [72, 24, 160], [84, 12, 90], [92, 16, 240]]

/**
 * Instant answers as a deck of flashcards. Picking an option answers the
 * card and turns it over: the back says right or wrong and shows the
 * correct answer. Move with the arrows, the keyboard or a swipe.
 */
export function Flashcards({ bank, images, attempt, onChange, onFinish }: Props) {
  const { exam, picks, checked, index } = attempt
  const q = exam[index]
  const pick = picks[index]
  const answered = checked[index]
  const right = answered && pick === q.answer
  // Which way up the card is; a card not turned by hand shows its back once answered.
  const [turned, setTurned] = useState<{ index: number; back: boolean } | null>(null)
  const flipped = turned?.index === index ? turned.back : answered
  const [direction, setDirection] = useState<'next' | 'prev'>('next')
  const frontRef = useRef<HTMLParagraphElement>(null)
  const backRef = useRef<HTMLHeadingElement>(null)
  const focusNext = useRef<'front' | 'back' | null>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const now = useNow()

  const done = checked.filter(Boolean).length
  const marks = exam.reduce((sum, x, i) => sum + (checked[i] && picks[i] === x.answer ? x.marks : 0), 0)
  const { current: streak, best } = streaks(attempt)
  const elapsed = now - attempt.startedAt
  const limit = bank.exam.durationMinutes * 60_000
  const following = nextOpen(attempt)
  const allDone = following === null

  useEffect(() => {
    const target = focusNext.current === 'back' ? backRef.current : focusNext.current === 'front' ? frontRef.current : null
    target?.focus({ preventScroll: true })
    focusNext.current = null
  })

  const go = (i: number) => {
    if (i < 0 || i >= exam.length || i === index) return
    setDirection(i > index ? 'next' : 'prev')
    focusNext.current = 'front'
    onChange({ ...attempt, index: i })
  }
  const answer = (option: number) => {
    if (answered) return
    const next = answerCard(attempt, option)
    if (next === attempt) return
    focusNext.current = 'back'
    setTurned(null)
    onChange(next)
  }
  const flip = (toBack: boolean) => {
    if (!answered) return
    focusNext.current = toBack ? 'back' : 'front'
    setTurned({ index, back: toBack })
  }
  const advance = () => (allDone ? onFinish(attempt) : go(following))

  // Keys: 1-4 or A-D answer, arrows move, F turns the card, Enter goes on.
  const keys = useRef({ answer, go, flip, advance, index, answered, flipped })
  keys.current = { answer, go, flip, advance, index, answered, flipped }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const k = keys.current
      const key = e.key.toLowerCase()
      const option = '1234'.indexOf(key) >= 0 ? '1234'.indexOf(key) : 'abcd'.indexOf(key)
      if (option >= 0 && !k.answered) k.answer(option)
      else if (e.key === 'ArrowRight') k.go(k.index + 1)
      else if (e.key === 'ArrowLeft') k.go(k.index - 1)
      else if (key === 'f' && k.answered) k.flip(!k.flipped)
      else if (e.key === 'Enter' && k.answered && t?.tagName !== 'BUTTON') k.advance()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: ReactPointerEvent) => {
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? index + 1 : index - 1)
  }

  return (
    <div className="dtest-flash">
      <div className="dtest-flash-stats">
        <div className="dtest-progress" aria-hidden>
          <span style={{ width: `${(done / exam.length) * 100}%` }} />
        </div>
        <span><strong>{done}</strong> / {exam.length} answered</span>
        <span>Marks <strong>{marks}</strong></span>
        <span className={`dtest-streak ${streak >= 3 ? 'dtest-hot' : ''}`}>Streak <strong key={streak}>{streak}</strong>{best > streak ? <> · best {best}</> : null}</span>
        <span className={elapsed > limit ? 'dtest-over' : undefined} title={`The real exam lasts ${bank.exam.durationMinutes} minutes`}>
          <strong>{clock(elapsed)}</strong> / {clock(limit)}
        </span>
      </div>

      <div className="dtest-deck-row">
        <button type="button" className="dtest-deck-arrow" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous card">
          <span className="material-symbols-outlined" aria-hidden>chevron_left</span>
        </button>

        <div className={`dtest-deck ${exam.length - index > 2 ? 'dtest-deck-2' : exam.length - index > 1 ? 'dtest-deck-1' : ''}`} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
          <div key={index} className={`dtest-card-enter dtest-card-enter-${direction}`}>
            <div className={`dtest-flip ${flipped ? 'dtest-flipped' : ''}`}>
              <section className="dtest-face dtest-face-front" aria-hidden={flipped} inert={flipped}>
                <p className="dtest-kicker">Card {index + 1} of {exam.length} · {q.sectionTitle}</p>
                <p className="dtest-flash-q" ref={frontRef} tabIndex={-1} id="dtest-flash-q">{q.question}</p>
                {q.image && images[q.image] && (
                  <img className="dtest-sign" src={images[q.image]} alt="The traffic sign this question asks about" />
                )}
                <div className="dtest-options" role="group" aria-labelledby="dtest-flash-q">
                  {q.options.map((text, o) => {
                    const verdict = answered && o === q.answer ? 'right' : answered && o === pick ? 'wrong' : ''
                    return (
                      <button
                        key={o}
                        type="button"
                        className={`dtest-option dtest-option-btn ${verdict ? `dtest-option-${verdict}` : ''}`}
                        aria-disabled={answered || undefined}
                        onClick={() => answer(o)}
                      >
                        <span className="dtest-letter" aria-hidden>{o + 1}</span>
                        <span className="dtest-option-text"><span className="dtest-sr">{LETTERS[o]}. </span>{text}</span>
                        {verdict && (
                          <>
                            <span className={`material-symbols-outlined dtest-${verdict}-icon`} aria-hidden>{verdict === 'right' ? 'check_circle' : 'cancel'}</span>
                            <span className="dtest-sr"> ({verdict === 'right' ? 'correct answer' : 'your answer'})</span>
                          </>
                        )}
                      </button>
                    )
                  })}
                </div>
                <div className="dtest-face-foot">
                  {answered
                    ? <button type="button" onClick={() => flip(true)}>Turn the card over</button>
                    : <span className="dtest-muted">Tap an answer to turn the card over.</span>}
                </div>
              </section>

              <section className={`dtest-face dtest-face-back ${right ? 'dtest-back-right' : 'dtest-back-wrong'}`} aria-hidden={!flipped} inert={!flipped}>
                {answered && (
                  <>
                    {right && flipped && (
                      <span className="dtest-bubbles" aria-hidden>
                        {BUBBLES.map((b, i) => <span key={i} style={{ left: `${b[0]}%`, width: b[1], height: b[1], animationDelay: `${b[2]}ms` }} />)}
                      </span>
                    )}
                    <h2 ref={backRef} tabIndex={-1} className="dtest-verdict">
                      <span className="material-symbols-outlined" aria-hidden>{right ? 'check_circle' : 'cancel'}</span>
                      {right ? 'Correct' : 'Not quite'}
                      <span className="dtest-verdict-marks">{right ? `+${q.marks}` : '+0'} marks</span>
                    </h2>
                    <p className="dtest-back-q">{q.question}</p>
                    <dl className="dtest-back-answers">
                      {!right && pick !== null && (
                        <div className="dtest-back-yours"><dt>Your answer</dt><dd>{LETTERS[pick]}. {q.options[pick]}</dd></div>
                      )}
                      <div className="dtest-back-correct"><dt>Correct answer</dt><dd>{LETTERS[q.answer]}. {q.options[q.answer]}</dd></div>
                    </dl>
                    {q.explanation && <p className="dtest-back-explain">{q.explanation}</p>}
                    {right && streak >= 3 && <p className="dtest-back-streak">{streak} in a row</p>}
                    <div className="dtest-face-foot">
                      <button type="button" className="dtest-primary" onClick={advance}>
                        {allDone ? 'See your result' : following === index + 1 ? 'Next card' : `Card ${following + 1}`}
                      </button>
                      <button type="button" onClick={() => flip(false)}>See the question</button>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>

        <button type="button" className="dtest-deck-arrow" onClick={() => go(index + 1)} disabled={index === exam.length - 1} aria-label="Next card">
          <span className="material-symbols-outlined" aria-hidden>chevron_right</span>
        </button>
      </div>

      <div role="status" className="dtest-sr">
        {answered ? `${right ? 'Correct' : 'Wrong'}. The answer is ${LETTERS[q.answer]}: ${q.options[q.answer]}.` : ''}
      </div>

      <nav className="dtest-dots" aria-label="Cards">
        {exam.map((x, i) => {
          const state = !checked[i] ? 'open' : picks[i] === x.answer ? 'right' : 'wrong'
          return (
            <button
              key={x.id}
              type="button"
              className={`dtest-dot dtest-dot-${state}`}
              aria-current={i === index ? 'true' : undefined}
              aria-label={`Card ${i + 1}, ${{ open: 'not answered', right: 'correct', wrong: 'wrong' }[state]}`}
              onClick={() => go(i)}
            >
              {i + 1}
            </button>
          )
        })}
      </nav>

      <div className="dtest-flash-foot">
        <span className="dtest-muted dtest-keys">Keys: <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>←</kbd> <kbd>→</kbd> move · <kbd>F</kbd> turn over · <kbd>Enter</kbd> next</span>
        {!allDone && <button type="button" onClick={() => onFinish(attempt)}>End now ({exam.length - done} unanswered score 0)</button>}
        {allDone && <button type="button" className="dtest-primary" onClick={() => onFinish(attempt)}>See your result</button>}
      </div>
    </div>
  )
}
