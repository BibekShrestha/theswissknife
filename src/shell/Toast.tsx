import type { ToastContent } from './useToast'

/**
 * The toast's live region. It stays mounted and only its content changes:
 * screen readers announce changes inside an existing live region, but often
 * miss one that is created at the same moment as its text. The CSS hides it
 * while empty.
 */
export function Toast({ message }: { message: ToastContent | null }) {
  return (
    <div className="shell-toast" role="status" aria-live="polite">
      {typeof message === 'object' && message
        ? <>{message.message} <button type="button" onClick={message.action.run}>{message.action.label}</button></>
        : message}
    </div>
  )
}
