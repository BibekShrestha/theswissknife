import { useEffect, useState } from 'react'
import type { ExamQuestion } from './exam'

/**
 * - `real`: the whole paper at once, like the office's exam; nothing is
 *   marked until it is submitted.
 * - `instant`: flashcards, one question at a time; picking an option
 *   answers it and turns the card over to show whether it was right.
 */
export type ExamStyle = 'real' | 'instant'

export interface Attempt {
  style: ExamStyle
  exam: ExamQuestion[]
  /** The option chosen for each question, or null. */
  picks: (number | null)[]
  /** Instant style only: a pick counts once it has been checked. */
  checked: boolean[]
  /** Instant style only: question indices in the order they were answered. */
  order: number[]
  /** Instant style only: the question on screen. */
  index: number
  startedAt: number
  finishedAt?: number
}

export function newAttempt(style: ExamStyle, exam: ExamQuestion[], now = Date.now()): Attempt {
  return { style, exam, picks: exam.map(() => null), checked: exam.map(() => false), order: [], index: 0, startedAt: now }
}

/** The answers that score: every pick on a real paper, only checked picks in instant style. */
export function countedAnswers(a: Attempt): (number | null)[] {
  return a.style === 'real' ? a.picks : a.picks.map((p, i) => (a.checked[i] ? p : null))
}

/** Instant style: answer the card on screen. A card can be answered once. */
export function answerCard(a: Attempt, option: number): Attempt {
  const i = a.index
  if (a.checked[i] || option < 0 || option >= a.exam[i].options.length) return a
  const picks = a.picks.slice()
  const checked = a.checked.slice()
  picks[i] = option
  checked[i] = true
  return { ...a, picks, checked, order: [...a.order, i] }
}

/** The next unanswered card after `from`, wrapping round, or null when all are answered. */
export function nextOpen(a: Attempt, from = a.index): number | null {
  const n = a.exam.length
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n
    if (!a.checked[i]) return i
  }
  return null
}

/** Correct answers in a row, in the order the cards were answered: the run now and the longest. */
export function streaks(a: Attempt): { current: number; best: number } {
  let current = 0
  let best = 0
  for (const i of a.order) {
    current = a.picks[i] === a.exam[i].answer ? current + 1 : 0
    best = Math.max(best, current)
  }
  return { current, best }
}

export const LETTERS = 'ABCDEFGH'

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** The current time, ticking every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])
  return now
}
