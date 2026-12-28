import { describe, expect, it } from 'vitest'
import { bsToDay, LAST_DAY } from './calendar'
import { defaults, readFragment, writeFragment } from './share'

const today = bsToDay({ year: 2083, month: 7, day: 8 })!

describe('fragment', () => {
  it('round-trips both tabs', () => {
    const convert = { ...defaults(today), date: bsToDay({ year: 2062, month: 2, day: 1 })! }
    expect(writeFragment(convert)).toBe('#d=2062-02-01')
    expect(readFragment('#d=2062-02-01', defaults(today))).toEqual(convert)

    const math = { ...defaults(today), tab: 'math' as const, op: 'sub' as const, amount: '35', unit: 'months' as const }
    expect(readFragment(writeFragment(math), defaults(today))).toEqual(math)
  })

  it('changes only what it carries', () => {
    const kept = { ...defaults(today), tab: 'math' as const, date: today - 9, from: today - 3, op: 'sub' as const, amount: '35' }
    expect(readFragment('#d=2062-02-01', kept)).toEqual({ ...kept, tab: 'convert', date: bsToDay({ year: 2062, month: 2, day: 1 })! })
    expect(readFragment('#t=math&n=7', kept)).toEqual({ ...kept, amount: '7' })
  })

  it('leaves what was there on anything odd', () => {
    expect(readFragment('', defaults(today))).toEqual(defaults(today))
    expect(readFragment('#d=2084-01-01', defaults(today))).toEqual(defaults(today))
    expect(readFragment('#d=2082-07-31', defaults(today))).toEqual(defaults(today))
    expect(readFragment('#t=math&n=-5&u=hours&o=x', defaults(today))).toEqual({ ...defaults(today), tab: 'math' })
  })

  it('keeps today inside the table', () => {
    expect(defaults(LAST_DAY + 400).date).toBe(LAST_DAY)
  })
})
