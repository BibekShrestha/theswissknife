/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { currentPath, navigate } from './router'

const at = (path: string) => {
  history.replaceState(null, '', path)
  return currentPath()
}

describe('route changes', () => {
  it('drop a handed-off payload once the user leaves its target', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined) // jsdom has none
    const { sendTo, takeHandoff } = await import('./handoff')
    sendTo('sqlite', { name: 'x.csv', text: 'secret' })
    navigate('/jq')
    navigate('/sqlite')
    expect(takeHandoff('sqlite')).toBeNull()

    sendTo('sqlite', { name: 'x.csv', text: 'secret' })
    expect(takeHandoff('sqlite')).toEqual({ name: 'x.csv', text: 'secret' })
  })
})

describe('scroll position', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('starts a new route at the top, without the smooth scroll', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    at('/jq')
    navigate('/curl')
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' })
  })

  it('stays put when the route does not change', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    at('/jq#z=state')
    navigate('/jq')
    navigate('/jq/#z=other')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('leaves Back to the browser', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    at('/jq')
    navigate('/curl')
    scrollTo.mockClear()
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    history.back()
    await popped
    expect(currentPath()).toBe('jq')
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

describe('currentPath', () => {
  it('reads tool slugs with or without a trailing slash', () => {
    expect(at('/')).toBe('')
    expect(at('/jq')).toBe('jq')
    expect(at('/jq/')).toBe('jq')
  })

  it('treats /index.html as the landing page', () => {
    expect(at('/index.html')).toBe('')
  })

  it('reads a tool page by its file name too (/jq.html is the page the build emits for /jq)', () => {
    expect(at('/jq.html')).toBe('jq')
  })
})
