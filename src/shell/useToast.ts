import { useCallback, useEffect, useRef, useState } from 'react'

const VISIBLE_MS = 4000
/** Long enough to read the message, decide and reach the button. */
const ACTION_VISIBLE_MS = 8000

export interface ToastAction {
  label: string
  run: () => void
}

/** What `<Toast>` shows: a message, or one with a button. */
export type ToastContent = string | { message: string; action: ToastAction }

export function useToast() {
  const [toast, setToast] = useState<ToastContent | null>(null)
  const timer = useRef<number>(undefined)

  useEffect(() => {
    return () => clearTimeout(timer.current)
  }, [])

  const dismissToast = useCallback(() => {
    clearTimeout(timer.current)
    setToast(null)
  }, [])

  const showToast = useCallback((message: string, action?: ToastAction) => {
    const expire = () => {
      // Don't take the button away from under the pointer or the focus.
      if (action && document.querySelector('.shell-toast:hover, .shell-toast:focus-within')) timer.current = window.setTimeout(expire, 1000)
      else setToast(null)
    }
    clearTimeout(timer.current)
    setToast(action ? { message, action: { label: action.label, run: () => { dismissToast(); action.run() } } } : message)
    timer.current = window.setTimeout(expire, action ? ACTION_VISIBLE_MS : VISIBLE_MS)
  }, [dismissToast])

  return { toast, showToast, dismissToast }
}
