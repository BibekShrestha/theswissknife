import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Annotation, EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

export interface MarkdownEditorHandle {
  scroller(): HTMLElement | null
  focus(): void
  /** Inserts at `at`, or replaces the selection; the cursor ends after it. */
  insert(text: string, at?: number): void
}

interface Props {
  value: string
  /** While this is still the whole document, a paste replaces it. */
  sample: string
  /** Called for the user's edits, not for a `value` set from outside. */
  onChange: (value: string) => void
  onScroll: () => void
  /** `at`: the document position under the drop, when there is one. */
  onDropFiles: (files: File[], at: number | null) => void
  ref?: Ref<MarkdownEditorHandle>
}

/** Colours come from theme.css variables, so both site themes work unchanged. */
const mdHighlight = HighlightStyle.define([
  { tag: t.heading, color: 'var(--accent)', fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--tok-str)' },
  { tag: t.monospace, color: 'var(--tok-key)' },
  { tag: t.quote, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.processingInstruction, t.contentSeparator], color: 'var(--muted)' },
  { tag: t.list, color: 'var(--tok-num)' },
  { tag: [t.meta, t.comment], color: 'var(--muted)' },
])

const chrome = EditorView.theme({
  '&': { height: '100%', fontSize: '13.5px', backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '14px 0', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 16px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-dim) !important' },
  '.cm-placeholder': { color: 'var(--muted)' },
})

/** The document was set from the `value` prop. */
const fromValue = Annotation.define<boolean>()

export default function MarkdownEditor({ value, sample, onChange, onScroll, onDropFiles, ref }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const handlers = useRef({ value, onChange, onScroll, onDropFiles })
  handlers.current = { value, onChange, onScroll, onDropFiles }

  useImperativeHandle(ref, () => ({
    scroller: () => viewRef.current?.scrollDOM ?? null,
    focus: () => viewRef.current?.focus(),
    insert: (text, at) => {
      const view = viewRef.current
      if (!view) return
      const { from, to } = at === undefined ? view.state.selection.main : { from: at, to: at }
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true })
      view.focus()
    },
  }), [])

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(mdHighlight),
          history(),
          EditorView.lineWrapping,
          cmPlaceholder('# Write or paste Markdown here, or drop a .md file and its images'),
          keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
          chrome,
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            const text = update.state.doc.toString()
            // `value` lags behind quick typing, so only a change from outside is held against it.
            const outside = update.transactions.some((tr) => tr.annotation(fromValue))
            if (!outside || text !== handlers.current.value) handlers.current.onChange(text)
          }),
          EditorView.domEventHandlers({
            paste: (_, view) => {
              if (view.state.doc.toString() === sample) view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
              return false
            },
            scroll: () => handlers.current.onScroll(),
            drop: (event, view) => {
              const files = [...event.dataTransfer?.files ?? []]
              if (!files.length) return false
              event.preventDefault()
              handlers.current.onDropFiles(files, view.posAtCoords({ x: event.clientX, y: event.clientY }))
              return true
            },
          }),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      viewRef.current = null
      view.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // External replacements (open file, clear, sample) — echo-guarded.
  useEffect(() => {
    const view = viewRef.current
    if (view && value !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, annotations: fromValue.of(true) })
    }
  }, [value])

  return <div ref={hostRef} className="md-editor-host" />
}
