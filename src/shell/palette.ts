/**
 * The command palette is the shell's only keyboard entry point, and opening it
 * is the only thing a keystroke can do on its own. Bare keys were tried first
 * and were a mistake: a stray '3' navigated away from whatever was on screen,
 * and nothing about the new page said how to get back. Every jump now costs a
 * modifier chord, a search and a deliberate ↵.
 *
 * Only the key and the open signal live here — the palette UI and the search
 * (./search) are lazy chunks, so the shell bundle carries the entry point and
 * nothing more.
 */

const OPEN = 'shell:open-palette'

/** Opens the palette from anywhere, without threading a callback through. */
export const openPalette = () => window.dispatchEvent(new Event(OPEN))

export function onOpenPalette(fn: () => void) {
  window.addEventListener(OPEN, fn)
  return () => window.removeEventListener(OPEN, fn)
}

/** The parts of a KeyboardEvent the matcher reads. */
export interface KeyLike {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  isComposing?: boolean
  keyCode?: number
}

/** ⌘K on a Mac, Ctrl K elsewhere — and nothing else, in any context. */
export function isPaletteKey(event: KeyLike): boolean {
  // Mid-composition keystrokes belong to the IME; older browsers report the
  // state only as keyCode 229.
  if (event.isComposing || event.keyCode === 229) return false
  if (event.altKey || event.shiftKey) return false
  if (!event.metaKey && !event.ctrlKey) return false
  return event.key.toLowerCase() === 'k'
}

const isApple = () =>
  typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent)

/** Label for the chord, so the hint matches the keyboard in front of you. */
export const paletteKeyLabel = () => (isApple() ? '⌘K' : 'Ctrl K')
