import type { Question } from './bank'

export interface BrowseFilter {
  /** A section id, or '' for every section. */
  section: string
  /** Words that must all appear in the question or one of its options. */
  query: string
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'")

/** The questions matching a topic and a free-text search, in bank order. */
export function filterQuestions(questions: Question[], { section, query }: BrowseFilter): Question[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const number = /^#?\d+$/.test(query.trim()) ? Number(query.trim().replace('#', '')) : null
  return questions.filter((q) => {
    if (section && q.section !== section) return false
    if (number !== null && q.id === number) return true
    if (!words.length) return true
    const text = fold([q.question, ...q.options].join(' '))
    return words.every((w) => text.includes(w))
  })
}
