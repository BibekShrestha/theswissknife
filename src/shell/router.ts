import { createElement, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

/**
 * Minimal path router. No dependency — the site only needs
 * "pathname → tool slug" with pushState navigation.
 */

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

const listeners = new Set<() => void>()
/**
 * Also announced on window as 'shell:route' (detail: the new path) for code
 * that lives in tool chunks and must not pull the router's state into them —
 * handoff.ts drops a payload the user walked away from.
 */
export const emit = () => {
  listeners.forEach((fn) => fn())
  window.dispatchEvent(new CustomEvent('shell:route', { detail: currentPath() }))
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Current route relative to base: '' for the landing page, 'jq', 'jwt', …
 * The files behind those routes also answer under their own names —
 * /index.html, and /jq.html (the per-tool page the build emits) — so the
 * extension is dropped and index means the landing page.
 */
export function currentPath(): string {
  let p = location.pathname
  if (BASE && p.startsWith(BASE)) p = p.slice(BASE.length)
  return p
    .replace(/^\/+|\/+$/g, '')
    .replace(/(?:^|\/)index\.html$/, '')
    .replace(/\.html$/, '')
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, currentPath)
}

export function navigate(to: string) {
  // pushState treats an empty url as "keep the current one", so the landing
  // page — BASE + '/' — has to be spelled out when BASE is '' (dev, apex site).
  const from = currentPath()
  history.pushState(null, '', `${BASE}${to}` || '/')
  // A new page starts at the top, at once ('instant': theme.css scrolls smoothly).
  // Back and Forward don't come through here, so the browser restores theirs.
  if (currentPath() !== from) scrollTo({ top: 0, behavior: 'instant' })
  emit()
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string
}

export function Link({ to, onClick, ...props }: LinkProps) {
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate(to)
  }
  return createElement('a', { ...props, href: BASE + to, onClick: handleClick })
}
