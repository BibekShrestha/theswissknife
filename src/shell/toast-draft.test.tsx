// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toast } from './Toast'
import { clearDrafts, useDraft } from './useDraft'
import { useToast } from './useToast'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root | null

const mount = (node: React.ReactNode) => {
  root = createRoot(host)
  act(() => root!.render(<StrictMode>{node}</StrictMode>))
}
const leave = () => { act(() => root?.unmount()); root = null }

beforeEach(() => {
  vi.useFakeTimers()
  clearDrafts()
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  leave()
  host.remove()
  vi.useRealTimers()
})

describe('toast', () => {
  let api: ReturnType<typeof useToast>
  function Probe() {
    api = useToast()
    return <Toast message={api.toast} />
  }
  const region = () => host.querySelector('[role=status]')!
  const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

  it('is empty until used, and a plain one goes after 4 s', () => {
    mount(<Probe />)
    const before = region()
    expect(before.childNodes).toHaveLength(0) // the CSS hides :empty
    act(() => api.showToast('Copied'))
    expect(region()).toBe(before)
    expect(region().textContent).toBe('Copied')
    tick(4000)
    expect(region().childNodes).toHaveLength(0)
  })

  it('keeps one with an action for 8 s, runs it once and goes', () => {
    mount(<Probe />)
    const run = vi.fn()
    act(() => api.showToast('Input cleared', { label: 'Undo', run }))
    tick(7900)
    act(() => region().querySelector('button')!.click())
    expect(run).toHaveBeenCalledTimes(1)
    expect(region().childNodes).toHaveLength(0)
    act(() => api.showToast('Input cleared', { label: 'Undo', run }))
    tick(8000)
    expect(region().childNodes).toHaveLength(0)
  })

  it('waits while the button has focus', () => {
    mount(<Probe />)
    act(() => api.showToast('Input cleared', { label: 'Undo', run() {} }))
    region().querySelector('button')!.focus()
    tick(20_000)
    expect(region().textContent).toContain('Undo')
    ;(document.activeElement as HTMLElement).blur()
    tick(1000)
    expect(region().childNodes).toHaveLength(0)
  })

  it('shows what the action itself reports, and can be dismissed', () => {
    mount(<Probe />)
    act(() => api.showToast('Input cleared', { label: 'Undo', run: () => api.showToast('Input is back') }))
    act(() => region().querySelector('button')!.click())
    expect(region().textContent).toBe('Input is back')
    act(() => api.dismissToast())
    expect(region().childNodes).toHaveLength(0)
  })
})

describe('useDraft', () => {
  let set: (v: string) => void
  function Field({ name = 'a', incoming }: { name?: string; incoming?: string }) {
    const [value, setValue] = useDraft(name, () => 'sample', incoming)
    set = setValue
    return <p>{value}</p>
  }
  const text = () => host.textContent

  it('keeps a value across unmounting, per key', () => {
    mount(<Field />)
    expect(text()).toBe('sample')
    act(() => set('mine'))
    leave()
    mount(<Field name="b" />)
    expect(text()).toBe('sample')
    leave()
    mount(<Field />)
    expect(text()).toBe('mine')
  })

  it('keeps an emptied field empty', () => {
    mount(<Field />)
    act(() => set(''))
    leave()
    mount(<Field />)
    expect(text()).toBe('')
  })

  it('lets a link win, and remembers it', () => {
    mount(<Field />)
    act(() => set('mine'))
    leave()
    mount(<Field incoming="linked" />)
    expect(text()).toBe('linked')
    leave()
    mount(<Field />)
    expect(text()).toBe('linked')
  })

  it('writes nothing to storage or the address', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const href = location.href
    mount(<Field />)
    act(() => set('private'))
    leave()
    expect(setItem).not.toHaveBeenCalled()
    expect(location.href).toBe(href)
    setItem.mockRestore()
  })
})
