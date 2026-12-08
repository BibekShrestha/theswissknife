import { useEffect, useState } from 'react'
import type { ExamQuestion } from './exam'

/**
 * - `real`: the whole paper at once, like the office's exam; nothing is
 *   marked until it is submitted.
 * - `instant`: one question at a time, each checked as you go.
 */
export type ExamStyle = 'real' | 'instant'

export interface Attempt {
  style: ExamStyle
  exam: ExamQuestion[]
  /** The option chosen for each question, or null. */
  picks: (number | null)[]
  /** Instant style only: a pick counts once it has been checked. */
  checked: boolean[]
  /** Instant style only: the question on screen. */
  index: number
  startedAt: number
  finishedAt?: number
}

export function newAttempt(style: ExamStyle, exam: ExamQuestion[], now = Date.now()): Attempt {
  return { style, exam, picks: exam.map(() => null), checked: exam.map(() => false), index: 0, startedAt: now }
}

/** The answers that score: every pick on a real paper, only checked picks in instant style. */
export function countedAnswers(a: Attempt): (number | null)[] {
  return a.style === 'real' ? a.picks : a.picks.map((p, i) => (a.checked[i] ? p : null))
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
