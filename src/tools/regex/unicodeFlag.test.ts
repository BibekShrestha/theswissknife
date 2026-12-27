import { describe, expect, it } from 'vitest'
import { blockingFlag } from './unicodeFlag'

describe('blockingFlag', () => {
  it('names the flag that refuses everyday escapes', () => {
    for (const pattern of ['foo\\-bar', '\\b\\d+\\_\\w+', '"([^\\"]+)\\"']) {
      expect(blockingFlag(pattern, 'gu')).toEqual({ flag: 'u', needed: false })
      expect(blockingFlag(pattern, 'gv')).toEqual({ flag: 'v', needed: false })
    }
    expect(blockingFlag('[(]', 'v')).toEqual({ flag: 'v', needed: false })
    expect(blockingFlag('[\u{1F600}]\\-', 'u')).toEqual({ flag: 'u', needed: true })
  })

  it('says nothing when the flag is not the problem', () => {
    expect(blockingFlag('foo\\-bar', 'g')).toBeNull()
    expect(blockingFlag('foo-bar', 'gu')).toBeNull()
    expect(blockingFlag('(foo', 'gu')).toBeNull()
  })

  it('notices syntax that would change meaning without the flag', () => {
    expect(blockingFlag('\\p{Lu}\\-x', 'u')).toEqual({ flag: 'u', needed: true })
    expect(blockingFlag('\\p{Nonsense}', 'u')).toEqual({ flag: 'u', needed: true })
    for (const pattern of ['[[a-z][0-9]]\\-', '[a[b]]\\-', '[^x[a[b]]]\\-']) {
      expect(blockingFlag(pattern, 'v')).toEqual({ flag: 'v', needed: true })
    }
    // brackets, but no class inside another
    for (const pattern of ['[a][b]\\-', '[\\[a]\\-', '\\[[a]\\-', '\\[([^[\\]]+)\\]']) {
      expect(blockingFlag(pattern, 'v')).toEqual({ flag: 'v', needed: false })
    }
    // an escaped backslash, then a plain p
    expect(blockingFlag('\\\\p\\-', 'u')).toEqual({ flag: 'u', needed: false })
  })
})
