import { describe, expect, it } from 'vitest'
import { isPaletteKey, type KeyLike } from './palette'

const press = (key: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key, ...extra })

describe('isPaletteKey', () => {
  it('opens on ⌘K and Ctrl K', () => {
    expect(isPaletteKey(press('k', { metaKey: true }))).toBe(true)
    expect(isPaletteKey(press('k', { ctrlKey: true }))).toBe(true)
    expect(isPaletteKey(press('K', { metaKey: true }))).toBe(true)
  })

  /**
   * The reason the palette exists: a bare key fires by accident, and an
   * accidental jump costs whatever was on screen.
   */
  it('ignores k with no modifier held', () => {
    expect(isPaletteKey(press('k'))).toBe(false)
    expect(isPaletteKey(press('K', { shiftKey: true }))).toBe(false)
  })

  it('ignores every other key and combination', () => {
    for (const key of ['j', '1', 'h', '?', 'Escape', 'Enter']) {
      expect(isPaletteKey(press(key, { metaKey: true }))).toBe(false)
      expect(isPaletteKey(press(key))).toBe(false)
    }
    expect(isPaletteKey(press('k', { metaKey: true, altKey: true }))).toBe(false)
    expect(isPaletteKey(press('k', { metaKey: true, shiftKey: true }))).toBe(false)
  })

  it('stays out of the way of an IME', () => {
    expect(isPaletteKey(press('k', { metaKey: true, isComposing: true }))).toBe(false)
    expect(isPaletteKey(press('Process', { metaKey: true, keyCode: 229 }))).toBe(false)
  })
})
