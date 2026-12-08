import { describe, expect, it } from 'vitest'
import bankAK from './data/category-ak.json'
import { validateBank, type Question } from './bank'
import { filterQuestions } from './filter'

const q = (id: number, section: string, question: string, options: string[]): Question => ({ id, section, question, options, answer: 0 })
const list = [
  q(1, 'a', 'Who should be given priority at a zebra crossing?', ['bus', 'truck', 'pedestrian', 'car']),
  q(2, 'a', 'What does the driver’s license show?', ['Name', 'Age', 'Both', 'None']),
  q(3, 'b', 'What does this traffic sign indicate?', ['No U-turn', 'Left turn', 'Right turn', 'Stop']),
]

describe('filterQuestions', () => {
  it('keeps everything with no filter, in order', () => {
    expect(filterQuestions(list, { section: '', query: '' }).map((x) => x.id)).toEqual([1, 2, 3])
  })

  it('filters by topic', () => {
    expect(filterQuestions(list, { section: 'b', query: '' }).map((x) => x.id)).toEqual([3])
  })

  it('needs every word, in the question or an option, ignoring case', () => {
    expect(filterQuestions(list, { section: '', query: 'ZEBRA pedestrian' }).map((x) => x.id)).toEqual([1])
    expect(filterQuestions(list, { section: '', query: 'u-turn' }).map((x) => x.id)).toEqual([3])
    expect(filterQuestions(list, { section: '', query: 'zebra u-turn' })).toEqual([])
  })

  it("matches straight and curly apostrophes alike", () => {
    expect(filterQuestions(list, { section: '', query: "driver's" }).map((x) => x.id)).toEqual([2])
  })

  it('finds a question by number', () => {
    expect(filterQuestions(list, { section: '', query: '#2' }).map((x) => x.id)).toEqual([2])
    expect(filterQuestions(list, { section: 'b', query: '2' })).toEqual([])
  })

  it('works on the shipped bank', () => {
    const bank = validateBank(bankAK)
    expect(filterQuestions(bank.questions, { section: 'signals', query: '' })).toHaveLength(110)
    expect(filterQuestions(bank.questions, { section: '', query: 'helmet' }).length).toBeGreaterThan(0)
  })
})
