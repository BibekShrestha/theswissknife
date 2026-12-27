import { useEffect, useRef } from 'react'
import type { ToastContent } from './useToast'

/**
 * Focus goes back to where it was before the toast's button, else to the
 * tool's main field: its first editable one. An element that is gone, hidden
 * or disabled does not take it, so the next is tried.
 */
function returnFocus(before: HTMLElement | null) {
  const main = document.getElementById('main-content')
  for (const element of [before, ...(main?.querySelectorAll<HTMLElement>(':read-write:not(:disabled)') ?? [])]) {
    if (document.activeElement !== document.body) return
    element?.focus()
  }
  if (document.activeElement !== document.body || !main) return
  main.tabIndex = -1
  main.focus()
}

/**
 * The toast's live region. It stays mounted and only its content changes:
 * screen readers announce changes inside an existing live region, but often
 * miss one that is created at the same moment as its text. The CSS hides it
 * while empty.
 */
export function Toast({ message }: { message: ToastContent | null }) {
  const before = useRef<HTMLElement | null>(null)
  const returning = useRef<'pressed' | 'returned' | null>(null)
  // On every render: a tool may take the element away only once its worker answers.
  useEffect(() => {
    const element = before.current
    if (!returning.current || (element && document.activeElement === element)) return
    // After that, a focus that left an element still there was moved by the user.
    if (returning.current === 'pressed' || !element?.isConnected) returnFocus(element)
    returning.current = element && document.activeElement === element ? 'returned' : null
  })
  return (
    <div className="shell-toast" role="status" aria-live="polite">
      {typeof message === 'object' && message
        ? <>{message.message} <button
            type="button"
            // Nothing before it means the window itself came back into focus.
            onFocus={(event) => { before.current = (event.relatedTarget as HTMLElement | null) ?? before.current }}
            onClick={(event) => {
              // A press by pointer has a click count: a tap must not open a phone's keyboard.
              if (!event.detail) returning.current = 'pressed'
              message.action.run()
            }}
          >{message.action.label}</button></>
        : message}
    </div>
  )
}
