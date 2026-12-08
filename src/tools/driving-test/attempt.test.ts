import { describe, expect, it } from 'vitest'
import bankB from './data/category-b.json'
import { clock, countedAnswers, newAttempt } from './attempt'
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

describe('clock', () => {
  it('writes mm:ss', () => {
    expect(clock(0)).toBe('00:00')
    expect(clock(61_999)).toBe('01:01')
    expect(clock(30 * 60_000)).toBe('30:00')
    expect(clock(-5)).toBe('00:00')
  })
})
