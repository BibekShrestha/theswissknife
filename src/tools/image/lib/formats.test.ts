import { describe, expect, it } from 'vitest'
import { scaleOnlyFormats } from './formats'

const labels = (...args: Parameters<typeof scaleOnlyFormats>) => scaleOnlyFormats(...args).map((f) => f.label)

describe('scaleOnlyFormats', () => {
  it('reads the queue when each file keeps its format', () => {
    expect(labels('keep', ['png'])).toEqual(['PNG'])
    expect(labels('keep', ['jpeg', 'gif', 'png', 'png'])).toEqual(['PNG', 'GIF'])
    expect(labels('keep', ['jpeg', 'webp'])).toEqual([])
    expect(labels('keep', [])).toEqual([])
  })

  it('counts inputs that can only be written as PNG', () => {
    expect(labels('keep', ['svg'])).toEqual(['PNG'])
  })

  it('goes by the chosen format otherwise', () => {
    expect(labels('webp', ['png'])).toEqual([])
    expect(labels('gif', ['jpeg'])).toEqual(['GIF'])
    expect(labels('png', [])).toEqual(['PNG'])
  })
})
