/**
 * Question banks: one JSON file per licence category in ./data, written by
 * data/extract.py from the Department of Transport Management's published
 * collections. The files are content, not code — anyone can correct a
 * question or add an explanation there — so they are checked on load and
 * a broken file is reported by what is wrong, never half-used.
 */

export interface Section {
  id: string
  title: string
  /** Questions in the official pool for this area, as the weightage table states it. */
  pool: number
  /** Questions drawn from this area in every exam. */
  questions: number
  /** Marks each of those questions carries. */
  marks: number
}

export interface Question {
  id: number
  section: string
  question: string
  options: string[]
  /** Index into `options`. */
  answer: number
  /** Path of a picture under ./data (traffic signs). */
  image?: string
  /** Shown after the answer is checked. The 2082/83 collections give none. */
  explanation?: string
}

export interface Bank {
  id: string
  title: string
  vehicles: string
  source: { title: string; publisher: string; url: string }
  exam: { durationMinutes: number; passMarks: number }
  sections: Section[]
  questions: Question[]
}

export type CategoryId = 'b' | 'ak'

/** The first is the default. */
export const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: 'ak', label: 'Category A & K' },
  { id: 'b', label: 'Category B' },
]

const loaders: Record<CategoryId, () => [Promise<{ default: unknown }>, Promise<{ default: Record<string, string> }>]> = {
  b: () => [import('./data/category-b.json'), import('./data/signs-b')],
  ak: () => [import('./data/category-ak.json'), import('./data/signs-ak')],
}

export interface Loaded {
  bank: Bank
  /** Picture URLs keyed by a question's `image` path. */
  images: Record<string, string>
}

export async function loadCategory(id: CategoryId): Promise<Loaded> {
  const [bank, images] = await Promise.all(loaders[id]())
  return { bank: validateBank(bank.default), images: images.default }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

/** Check a parsed bank file and return it typed, or throw naming the first problem. */
export function validateBank(raw: unknown): Bank {
  const fail = (what: string): never => {
    throw new Error(`Question bank: ${what}`)
  }
  if (!isObject(raw)) return fail('not an object')
  const { id, title, vehicles, source, exam, sections, questions } = raw
  if (!isText(id) || !isText(title) || typeof vehicles !== 'string') return fail('missing id, title or vehicles')
  if (!isObject(source) || !isText(source.url)) return fail('missing source')
  if (!isObject(exam) || !isCount(exam.passMarks) || !isCount(exam.durationMinutes)) return fail('missing exam rules')
  if (!Array.isArray(sections) || !sections.length) return fail('no sections')
  if (!Array.isArray(questions)) return fail('no questions')

  const sectionIds = new Set<string>()
  for (const [i, s] of sections.entries()) {
    if (!isObject(s) || !isText(s.id) || !isText(s.title) || !isCount(s.pool) || !isCount(s.questions) || !isCount(s.marks)) {
      return fail(`section ${i + 1} is incomplete`)
    }
    if (sectionIds.has(s.id)) return fail(`section "${s.id}" appears twice`)
    sectionIds.add(s.id)
  }

  const ids = new Set<number>()
  for (const [i, q] of questions.entries()) {
    const at = isObject(q) && isCount(q.id) ? `question ${q.id}` : `question #${i + 1}`
    if (!isObject(q) || !isCount(q.id)) return fail(`${at} has no id`)
    if (ids.has(q.id)) return fail(`${at} appears twice`)
    ids.add(q.id)
    if (!isText(q.section) || !sectionIds.has(q.section)) return fail(`${at} names an unknown section`)
    if (!isText(q.question)) return fail(`${at} has no text`)
    if (!Array.isArray(q.options) || q.options.length < 2 || !q.options.every(isText)) return fail(`${at} needs at least two options`)
    if (!isCount(q.answer) || q.answer >= q.options.length) return fail(`${at} has no valid answer`)
    if (q.image !== undefined && !isText(q.image)) return fail(`${at} has a bad image path`)
    if (q.explanation !== undefined && typeof q.explanation !== 'string') return fail(`${at} has a bad explanation`)
  }

  for (const s of sections as Section[]) {
    const have = (questions as Question[]).filter((q) => q.section === s.id).length
    if (have < s.questions) return fail(`section "${s.title}" asks ${s.questions} questions but has ${have}`)
  }
  if (!(sections as Section[]).some((s) => s.questions > 0)) return fail('no section asks any questions')
  return raw as unknown as Bank
}

/** Marks for a full paper: every section's questions times their marks. */
export function totalMarks(bank: Pick<Bank, 'sections'>): number {
  return bank.sections.reduce((sum, s) => sum + s.questions * s.marks, 0)
}

export function questionCount(bank: Pick<Bank, 'sections'>): number {
  return bank.sections.reduce((sum, s) => sum + s.questions, 0)
}
