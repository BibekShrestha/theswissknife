import { useEffect, useSyncExternalStore } from 'react'

const KEY = 'tsk.theme'
const LEGACY_KEY = 'jqplay.theme'

type Theme = 'dark' | 'light'

function storedTheme(): Theme | null {
  try {
    const stored = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY)
    if (stored === 'dark' || stored === 'light') return stored
  } catch {
    // storage unavailable
  }
  return null
}

const systemQuery = () => window.matchMedia('(prefers-color-scheme: light)')
const systemTheme = (): Theme => (systemQuery().matches ? 'light' : 'dark')

let chosen = storedTheme()
const listeners = new Set<() => void>()

const getTheme = (): Theme => chosen ?? systemTheme()

function subscribe(fn: () => void) {
  const query = systemQuery()
  listeners.add(fn)
  query.addEventListener('change', fn)
  return () => {
    listeners.delete(fn)
    query.removeEventListener('change', fn)
  }
}

function toggleTheme() {
  chosen = getTheme() === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem(KEY, chosen)
  } catch {
    // not fatal
  }
  listeners.forEach((fn) => fn())
}

/**
 * Site-wide theme: one value, since the toolbar's toggle and the drawer's are
 * mounted together. Until a toggle is used the page follows the OS, including
 * later changes; only an explicit toggle is remembered.
 */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, getTheme, (): Theme => 'light')

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.colorScheme = theme
    // index.html carries one theme-color per OS scheme so the browser bar is
    // right before any script runs; once a theme is chosen both follow it.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = theme === 'dark' ? '#121212' : '#f7f7f5'
    }
  }, [theme])

  return [theme, toggleTheme]
}
