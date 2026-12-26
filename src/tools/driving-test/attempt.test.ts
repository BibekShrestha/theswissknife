import { describe, expect, it } from 'vitest'
import bankB from './data/category-b.json'
import { answerCard, clock, countedAnswers, newAttempt, nextOpen, streaks } from './attempt'
import { validateBank } from './bank'
import { drawExam, scoreExam } from './exam'

const bank = validateBank(bankB)

describe('countedAnswers', () => {
  it('counts every pick on a real paper', () => {
    const a = newAttempt('real', drawExam(bank), 0)
    a.picks = a.exam.map((q) => q.answer)
    expect(countedAnswers(a)).toEqual(a.picks)
    expect(scoreExam(a.exam, countedAnswers(a), bank)).toMatchObject({ marks: 100, passed: true })
  })

  it('counts only checked picks in instant style', () => {
    const a = newAttempt('instant', drawExam(bank), 0)
    a.picks = a.exam.map((q) => q.answer)
    a.checked = a.exam.map((_, i) => i < 15)
    const counted = countedAnswers(a)
    expect(counted.slice(0, 15)).toEqual(a.picks.slice(0, 15))
    expect(counted.slice(15).every((p) => p === null)).toBe(true)
    expect(scoreExam(a.exam, counted, bank)).toMatchObject({ marks: 60, answered: 15, passed: true })
  })

  it('starts empty', () => {
    const a = newAttempt('instant', drawExam(bank), 5)
    expect(a).toMatchObject({ style: 'instant', index: 0, startedAt: 5 })
    expect(a.picks.every((p) => p === null) && a.checked.every((c) => !c)).toBe(true)
  })
})

describe('flashcards', () => {
  it('answers the card on screen once and records the order', () => {
    let a = newAttempt('instant', drawExam(bank), 0)
    a = answerCard({ ...a, index: 3 }, 1)
    expect(a.picks[3]).toBe(1)
    expect(a.checked[3]).toBe(true)
    expect(a.order).toEqual([3])
    expect(answerCard(a, 2)).toBe(a)
    expect(answerCard({ ...a, index: 4 }, 9).checked[4]).toBe(false)
  })

  it('finds the next unanswered card, wrapping round', () => {
    const a = newAttempt('instant', drawExam(bank), 0)
    expect(nextOpen(a)).toBe(1)
    a.checked = a.exam.map((_, i) => i !== 2)
    expect(nextOpen({ ...a, index: 20 })).toBe(2)
    expect(nextOpen({ ...a, checked: a.exam.map(() => true) })).toBeNull()
  })

  it('counts correct answers in a row in the order they were given', () => {
    let a = newAttempt('instant', drawExam(bank), 0)
    const answer = (i: number, right: boolean) => {
      const q = a.exam[i]
      a = answerCard({ ...a, index: i }, right ? q.answer : (q.answer + 1) % q.options.length)
    }
    expect(streaks(a)).toEqual({ current: 0, best: 0 })
    answer(5, true); answer(0, true); answer(9, true)
    answer(1, false)
    answer(2, true)
    expect(streaks(a)).toEqual({ current: 1, best: 3 })
  })
})

describe('clock', () => {
  it('writes mm:ss', () => {
    expect(clock(0)).toBe('00:00')
    expect(clock(61_999)).toBe('01:01')
    expect(clock(30 * 60_000)).toBe('30:00')
    expect(clock(-5)).toBe('00:00')
  })
})
