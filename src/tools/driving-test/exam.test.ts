import { describe, expect, it } from 'vitest'
import bankAK from './data/category-ak.json'
import bankB from './data/category-b.json'
import signsAK from './data/signs-ak'
import signsB from './data/signs-b'
import { questionCount, totalMarks, validateBank, type Bank, type Question } from './bank'
import { cryptoRandomInt, drawExam, scoreExam, type RandomInt } from './exam'

/** Deterministic stand-in for crypto: a small LCG. */
function seeded(seed: number): RandomInt {
  let s = seed >>> 0
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return (s >>> 16) % n // the high bits: an LCG's low bits cycle quickly
  }
}

function tinyBank(): Bank {
  const questions: Question[] = []
  let id = 1
  for (const [section, n] of [['a', 5], ['b', 3], ['c', 4]] as const) {
    for (let i = 0; i < n; i++) questions.push({ id: id++, section, question: `${section}${i}?`, options: ['w', 'x', 'y', 'z'], answer: i % 4 })
  }
  return {
    id: 't', title: 'Test', vehicles: '', source: { title: '', publisher: '', url: 'about:blank' },
    exam: { durationMinutes: 30, passMarks: 12 },
    sections: [
      { id: 'a', title: 'A', pool: 5, questions: 2, marks: 4 },
      { id: 'b', title: 'B', pool: 3, questions: 3, marks: 2 },
      { id: 'c', title: 'C', pool: 4, questions: 1, marks: 6 },
    ],
    questions,
  }
}

describe('drawExam', () => {
  it('takes exactly the weightage count from every section, in table order, without repeats', () => {
    const bank = tinyBank()
    for (let seed = 0; seed < 200; seed++) {
      const exam = drawExam(bank, seeded(seed))
      expect(exam.map((q) => q.section)).toEqual(['a', 'a', 'b', 'b', 'b', 'c'])
      expect(new Set(exam.map((q) => q.id)).size).toBe(exam.length)
      expect(exam.map((q) => q.marks)).toEqual([4, 4, 2, 2, 2, 6])
    }
  })

  it('reaches every question of a section and varies between draws', () => {
    const bank = tinyBank()
    const seen = new Set<number>()
    const papers = new Set<string>()
    for (let seed = 0; seed < 200; seed++) {
      const exam = drawExam(bank, seeded(seed))
      exam.forEach((q) => seen.add(q.id))
      papers.add(exam.map((q) => q.id).join(','))
    }
    expect(seen.size).toBe(bank.questions.length)
    expect(papers.size).toBeGreaterThan(20)
  })

  it('is uniform within a section', () => {
    const bank = tinyBank()
    const counts = new Map<number, number>()
    const runs = 20000
    for (let k = 0; k < runs; k++) {
      for (const q of drawExam(bank).filter((q) => q.section === 'a')) counts.set(q.id, (counts.get(q.id) ?? 0) + 1)
    }
    // each of the 5 questions in section a appears in 2/5 of papers
    for (const id of [1, 2, 3, 4, 5]) expect(Math.abs(counts.get(id)! / runs - 0.4)).toBeLessThan(0.03)
  })

  it('keeps the official option order', () => {
    const bank = tinyBank()
    for (const q of drawExam(bank, seeded(3))) expect(q.options).toEqual(['w', 'x', 'y', 'z'])
  })

  it('refuses a section that cannot fill its quota', () => {
    const bank = tinyBank()
    bank.sections[1].questions = 4
    expect(() => drawExam(bank, seeded(1))).toThrow(/has 3 questions; the exam asks for 4/)
  })

  it('draws the official paper from both shipped banks', () => {
    for (const raw of [bankB, bankAK]) {
      const bank = validateBank(raw)
      const exam = drawExam(bank)
      expect(exam).toHaveLength(25)
      expect(exam.reduce((s, q) => s + q.marks, 0)).toBe(100)
      const per = Object.fromEntries(bank.sections.map((s) => [s.id, exam.filter((q) => q.section === s.id).length]))
      expect(per).toEqual({ operation: 6, law: 5, mechanical: 3, pollution: 2, accident: 3, signals: 6 })
    }
  })
})

describe('cryptoRandomInt', () => {
  it('stays in range', () => {
    for (const n of [1, 2, 3, 7, 130]) {
      for (let i = 0; i < 500; i++) {
        const v = cryptoRandomInt(n)
        expect(v >= 0 && v < n && Number.isInteger(v)).toBe(true)
      }
    }
    expect(() => cryptoRandomInt(0)).toThrow(RangeError)
  })
})

describe('scoreExam', () => {
  const bank = tinyBank()
  const exam = drawExam(bank, seeded(9))
  const right = exam.map((q) => q.answer)
  const wrong = (i: number) => (exam[i].answer + 1) % 4

  it('gives full marks for all correct answers', () => {
    const s = scoreExam(exam, right, bank)
    expect(s).toMatchObject({ marks: 20, total: 20, correct: 6, answered: 6, asked: 6, passed: true })
    expect(s.sections.map((x) => [x.id, x.marks, x.total])).toEqual([['a', 8, 8], ['b', 6, 6], ['c', 6, 6]])
  })

  it('counts marks per question by its section', () => {
    const answers = right.map((a, i) => (i === 0 || i === 5 ? wrong(i) : a)) // lose 4 + 6
    const s = scoreExam(exam, answers, bank)
    expect(s.marks).toBe(10)
    expect(s.correct).toBe(4)
    expect(s.sections.find((x) => x.id === 'c')).toMatchObject({ correct: 0, marks: 0, total: 6 })
  })

  it('scores unanswered questions as 0 and counts them apart', () => {
    const answers = right.map((a, i) => (i < 2 ? null : a))
    const s = scoreExam(exam, answers, bank)
    expect(s).toMatchObject({ marks: 12, answered: 4, correct: 4 })
  })

  it('passes at exactly the pass mark and fails below it', () => {
    // 12 marks: both A (8) and two B (4)
    const at = right.map((a, i) => (i === 4 || i === 5 ? wrong(i) : a))
    expect(scoreExam(exam, at, bank)).toMatchObject({ marks: 12, passed: true })
    const below = right.map((a, i) => (i >= 3 ? wrong(i) : a))
    expect(scoreExam(exam, below, bank)).toMatchObject({ marks: 10, passed: false })
  })

  it('uses the official 60 of 100 on the shipped banks', () => {
    const real = validateBank(bankB)
    const paper = drawExam(real, seeded(1))
    const answers = paper.map((q, i) => (i < 15 ? q.answer : (q.answer + 1) % q.options.length))
    expect(scoreExam(paper, answers, real)).toMatchObject({ marks: 60, total: 100, passed: true })
    const fewer = paper.map((q, i) => (i < 14 ? q.answer : null))
    expect(scoreExam(paper, fewer, real)).toMatchObject({ marks: 56, passed: false })
  })
})

describe('shipped banks', () => {
  for (const [name, raw, signs] of [['B', bankB, signsB], ['A & K', bankAK, signsAK]] as const) {
    it(`Category ${name} matches the official collection's shape`, () => {
      const bank = validateBank(raw)
      expect(bank.questions).toHaveLength(500)
      expect(bank.questions.map((q) => q.id)).toEqual(Array.from({ length: 500 }, (_, i) => i + 1))
      expect(questionCount(bank)).toBe(25)
      expect(totalMarks(bank)).toBe(100)
      expect(bank.exam).toEqual({ durationMinutes: 30, passMarks: 60 })
      for (const s of bank.sections) expect(bank.questions.filter((q) => q.section === s.id)).toHaveLength(s.pool)
      for (const q of bank.questions) {
        expect(q.options).toHaveLength(4)
        // no empty option and no marker left dangling from the PDF ("… (D")
        for (const o of q.options) expect(o.trim() && !/\(\s*[A-Da-d]\s*$|^\)/.test(o), `question ${q.id}: ${o}`).toBeTruthy()
      }
    })

    it(`Category ${name} has a picture for every sign question, and no orphans`, () => {
      const bank = validateBank(raw)
      const used = bank.questions.flatMap((q) => (q.image ? [q.image] : []))
      for (const path of used) expect(signs[path], path).toBeTruthy()
      expect(Object.keys(signs).sort()).toEqual([...used].sort())
      for (const q of bank.questions) {
        if (/this traffic sign/i.test(q.question)) expect(q.image, `question ${q.id}`).toBeTruthy()
      }
    })
  }
})

describe('validateBank', () => {
  it('names what is wrong', () => {
    const bad = (mutate: (b: Bank) => void) => {
      const b = structuredClone(tinyBank())
      mutate(b)
      return () => validateBank(b)
    }
    expect(bad((b) => { b.questions[0].answer = 4 })).toThrow(/question 1 has no valid answer/)
    expect(bad((b) => { b.questions[1].section = 'zz' })).toThrow(/question 2 names an unknown section/)
    expect(bad((b) => { b.questions[2].id = 1 })).toThrow(/question 1 appears twice/)
    expect(bad((b) => { b.questions[0].options = ['only'] })).toThrow(/at least two options/)
    expect(bad((b) => { b.sections[2].questions = 9 })).toThrow(/asks 9 questions but has 4/)
    expect(() => validateBank(null)).toThrow(/not an object/)
    expect(validateBank(tinyBank()).id).toBe('t')
  })
})
