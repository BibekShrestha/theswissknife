import type { Bank, Question } from './bank'

/** A uniform random integer in [0, n). */
export type RandomInt = (n: number) => number

/** `crypto.getRandomValues` with rejection sampling, so no index is favoured. */
export const cryptoRandomInt: RandomInt = (n) => {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 32) throw new RangeError(`randomInt(${n})`)
  const limit = 2 ** 32 - (2 ** 32 % n)
  const buf = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}

export interface ExamQuestion extends Question {
  marks: number
  sectionTitle: string
}

/**
 * One paper as the office would set it: from every section, exactly the
 * number of questions the weightage table asks for, drawn without
 * repetition (a partial Fisher–Yates shuffle), sections in the table's
 * order. Options keep their official order — answers such as "Both A and
 * B" refer to it.
 */
export function drawExam(bank: Bank, randomInt: RandomInt = cryptoRandomInt): ExamQuestion[] {
  const paper: ExamQuestion[] = []
  for (const section of bank.sections) {
    const pool = bank.questions.filter((q) => q.section === section.id)
    if (pool.length < section.questions) {
      throw new Error(`“${section.title}” has ${pool.length} questions; the exam asks for ${section.questions}`)
    }
    for (let i = 0; i < section.questions; i++) {
      const j = i + randomInt(pool.length - i)
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
      paper.push({ ...pool[i], marks: section.marks, sectionTitle: section.title })
    }
  }
  return paper
}

export interface SectionScore {
  id: string
  title: string
  asked: number
  correct: number
  marks: number
  total: number
}

export interface Score {
  marks: number
  total: number
  correct: number
  answered: number
  asked: number
  passMarks: number
  passed: boolean
  sections: SectionScore[]
}

/** `answers[i]` is the option picked for `exam[i]`, or null if none was. */
export function scoreExam(exam: ExamQuestion[], answers: (number | null)[], bank: Pick<Bank, 'sections' | 'exam'>): Score {
  const sections = new Map<string, SectionScore>()
  for (const s of bank.sections) sections.set(s.id, { id: s.id, title: s.title, asked: 0, correct: 0, marks: 0, total: 0 })
  let marks = 0
  let total = 0
  let correct = 0
  let answered = 0
  exam.forEach((q, i) => {
    const s = sections.get(q.section)!
    const picked = answers[i] ?? null
    const right = picked === q.answer
    s.asked++
    s.total += q.marks
    total += q.marks
    if (picked !== null) answered++
    if (right) {
      s.correct++
      s.marks += q.marks
      marks += q.marks
      correct++
    }
  })
  return {
    marks,
    total,
    correct,
    answered,
    asked: exam.length,
    passMarks: bank.exam.passMarks,
    passed: marks >= bank.exam.passMarks,
    sections: [...sections.values()].filter((s) => s.asked > 0),
  }
}
