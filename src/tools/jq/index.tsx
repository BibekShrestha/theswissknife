import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useToast } from '../../shell/useToast'
import { OptionsPanel } from './components/OptionsPanel'
import './jq.css'
import { CheatsheetDrawer } from './components/CheatsheetDrawer'
import { examples } from './examples'
import { buildCliCommand, buildInvocation, wrapperColumnOffset } from './flags'
import { formatJson } from './jsonFormat'
import { downloadMeta, exitLabel, INVOCATION_ERROR, isSuccess, outputBytes, pickDisplay } from './output'
import type { ErrorPos, FilterEditorHandle } from './editor/FilterEditor'

// Lazy chunk: CodeMirror (+ the jq tooling worker) stays out of the main
// bundle; a plain textarea covers the instant before the chunk arrives.
const FilterEditor = lazy(() => import('./editor/FilterEditor'))

const FILTER_PLACEHOLDER = '. (jq filter — try .foo, map(select(…)), group_by(…))'
import { highlightJson } from './highlight'
import { encodeShareUrl } from './persist'
import { defaultOptions, type RunResult } from './types'
import { useJq } from './useJq'
import { useSession } from './useSession'

export default function App() {
  const { session, setFilter, setInput, setOptions, setAutoRun, replace, canRestore, restore, saveNote, noteShared } =
    useSession()
  const { filter, input, options, autoRun } = session
  // `current` is the latest run (may be a failure); `lastGood` is the most
  // recent successful run, preserved so mid-edit errors don't eat the output.
  const [current, setCurrent] = useState<RunResult | null>(null)
  const [lastGood, setLastGood] = useState<RunResult | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [splitPct, setSplitPct] = useState(46)
  const { toast, showToast } = useToast()
  const copy = useCopy(showToast)

  const filterRef = useRef<HTMLTextAreaElement>(null)
  const editorRef = useRef<FilterEditorHandle>(null)
  const mainRef = useRef<HTMLElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const handleResult = useCallback((r: RunResult) => {
    setCurrent(r)
    if (isSuccess(r)) setLastGood(r)
  }, [])

  const jq = useJq(handleResult, options.timeoutSec)

  // ---- running ----------------------------------------------------------
  const execute = useCallback(() => {
    const inv = buildInvocation(filter, options)
    if (inv.error) {
      handleResult({ stdout: '', stderr: inv.error, exitCode: INVOCATION_ERROR, ms: 0 })
      return
    }
    jq.run({ input, query: inv.query, flags: inv.flags })
  }, [filter, input, options, handleResult, jq.run])

  useEffect(() => {
    if (!autoRun) return
    const t = setTimeout(execute, 300)
    return () => clearTimeout(t)
  }, [execute, autoRun])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        execute()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [execute])

  // ---- sharing ----------------------------------------------------------
  const share = useCallback(async () => {
    const url = await encodeShareUrl(session)
    if (url.length > 30_000) {
      showToast('State too large to share via URL — trim the input')
      return
    }
    history.replaceState(null, '', url)
    noteShared(session)
    void copy(url, 'Share link')
  }, [session, noteShared, copy, showToast])

  // ---- filter helpers ---------------------------------------------------
  const insertIntoFilter = useCallback((code: string) => {
    if (editorRef.current) {
      editorRef.current.insert(code)
      return
    }
    // textarea fallback (editor chunk not loaded yet)
    const el = filterRef.current
    setFilter((prev) => {
      if (!el) return prev + code
      const start = el.selectionStart ?? prev.length
      const end = el.selectionEnd ?? prev.length
      const next = prev.slice(0, start) + code + prev.slice(end)
      requestAnimationFrame(() => {
        el.focus()
        el.selectionStart = el.selectionEnd = start + code.length
      })
      return next
    })
  }, [setFilter])

  const loadExample = useCallback((name: string) => {
    const ex = examples.find((e) => e.name === name)
    if (!ex) return
    replace({ filter: ex.filter, input: ex.input, options: { ...defaultOptions, ...structuredClone(ex.options ?? {}) } })
  }, [replace])

  // ---- input pane actions ------------------------------------------------
  const formatInput = useCallback(
    (spacing: number) => {
      // Re-indents the text itself, so numbers, escapes and repeated keys
      // reach jq exactly as they were written.
      const result = formatJson(input, spacing)
      if ('error' in result) showToast(result.error)
      else if (result.text === input) showToast(spacing ? 'Already formatted' : 'Already minified')
      else setInput(result.text)
    },
    [input, setInput, showToast],
  )

  const onPickFile = useCallback((f: File | undefined) => {
    if (!f) return
    void f.text().then((text) => replace({ input: text }, { own: true }))
  }, [replace])

  const onRestore = useCallback(() => {
    restore()
    showToast('Your filter, input and options are back')
    // The button usually goes away with the click; don't drop the focus with it.
    inputRef.current?.focus({ preventScroll: true })
  }, [restore, showToast])

  // ---- split drag --------------------------------------------------------
  const onDividerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    const main = mainRef.current
    if (!main) return
    const rect = main.getBoundingClientRect()
    const half = (e.currentTarget as HTMLElement).offsetWidth / 2
    document.body.classList.add('dragging')
    const move = (ev: PointerEvent) => {
      // position the divider's center under the cursor
      const pct = ((ev.clientX - rect.left - half) / rect.width) * 100
      setSplitPct(Math.min(78, Math.max(22, pct)))
    }
    const up = () => {
      document.body.classList.remove('dragging')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }, [])

  // ---- derived -----------------------------------------------------------
  const inputBytes = useMemo(() => new TextEncoder().encode(input).length, [input])

  // What the output pane shows: the current run whenever it printed
  // anything (a runtime error keeps the output before it, as in a terminal);
  // only a run that printed nothing falls back to the last good one, stale.
  const { display, stale: isStale } = pickDisplay(current, lastGood)
  const outBytes = useMemo(() => outputBytes(display?.stdout ?? ''), [display?.stdout])

  const outputNodes = useMemo(() => {
    if (!display?.stdout) return null
    const text = display.stdout.replace(/\0/g, '␀')
    return options.outputMode === 'json' ? highlightJson(text) : text
  }, [display?.stdout, options.outputMode])

  const compileError = current != null && current.exitCode === 3
  const exit = current ? exitLabel(current) : null
  const inputLabel = options.rawInput ? 'Input · raw text (-R)' : 'Input · JSON'

  const errorPos = useMemo<ErrorPos | null>(() => {
    if (!current || current.exitCode !== 3) return null
    const m = /line (\d+), column (\d+)/.exec(current.stderr)
    if (!m) return null
    const line = Number(m[1])
    // Errors on the $ARGS wrapper's synthetic trailing line would map to
    // nothing in the user's filter — show them only in the error strip.
    if (line > filter.split('\n').length) return null
    const column = line === 1 ? Math.max(1, Number(m[2]) - wrapperColumnOffset(options)) : Number(m[2])
    return { line, column }
  }, [current, options, filter])

  const indexInput = useMemo(
    () => ({ input, rawInput: options.rawInput, slurp: options.slurp, nullInput: options.nullInput }),
    [input, options.rawInput, options.slurp, options.nullInput],
  )

  const argNames = useMemo(
    () => options.namedArgs.map((a) => a.name.trim()).filter(Boolean),
    [options.namedArgs],
  )

  return (
    <div className="app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">jq</span> <span className="jq-brand-more">playground</span> <span className="badge" title="Real jq compiled to WebAssembly, running locally in your browser">{jq.fatal ? 'wasm failed' : jq.version ? `${jq.version} · wasm` : 'loading wasm…'}</span></>}
      >
        <select
          className="examples-select"
          value=""
          onChange={(e) => {
            loadExample(e.target.value)
            e.target.value = ''
          }}
        >
          <option value="" disabled>
            Examples…
          </option>
          {examples.map((ex) => (
            <option key={ex.name} value={ex.name}>
              {ex.name}
            </option>
          ))}
        </select>
        <button onClick={() => setSettingsOpen((v) => !v)} aria-label="Settings" title="Toggle settings panel" className={settingsOpen ? 'settings-on' : ''}>
          <span className="material-symbols-outlined" aria-hidden>{settingsOpen ? 'close' : 'tune'}</span>
        </button>
        <button onClick={() => setDrawerOpen(true)} aria-label="Reference" title="jq reference">
          <span className="material-symbols-outlined" aria-hidden>menu_book</span>
          <span className="jq-btn-label">Reference</span>
        </button>
        <button onClick={() => void copy(buildCliCommand(filter, options), 'Command')} aria-label="Copy command" title="Copy the equivalent terminal command">
          <span className="material-symbols-outlined" aria-hidden>content_copy</span>
        </button>
        <button onClick={share} aria-label="Share session" title="Copy a link that restores this exact session">
          <span className="material-symbols-outlined" aria-hidden>share</span>
        </button>
      </ToolHeader>

      <section className={`filter-row${compileError ? ' has-error' : ''}`}>
        <Suspense
          fallback={
            <textarea
              ref={filterRef}
              className="filter-input"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={FILTER_PLACEHOLDER}
              spellCheck={false}
              rows={Math.min(8, Math.max(1, filter.split('\n').length))}
            />
          }
        >
          <FilterEditor
            ref={editorRef}
            value={filter}
            onChange={setFilter}
            placeholder={FILTER_PLACEHOLDER}
            indexInput={indexInput}
            argNames={argNames}
            errorPos={errorPos}
          />
        </Suspense>
        <div className="run-controls">
          <label className="autorun" title="Re-run automatically as you type">
            <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} />
            auto
          </label>
          {jq.running ? (
            <button className="run-btn stop" onClick={jq.stop}>
              <span className="material-symbols-outlined" aria-hidden>stop</span> Stop
            </button>
          ) : (
            <button className="run-btn" onClick={execute} title="Run (⌘⏎ / Ctrl+⏎)">
              <span className="material-symbols-outlined" aria-hidden>play_arrow</span> Run
            </button>
          )}
        </div>
      </section>

      {settingsOpen && <OptionsPanel options={options} onChange={setOptions} />}

      <main id="main-content" className="panes" ref={mainRef}>
        <section className="pane input-pane" style={{ flexBasis: `${splitPct}%` }}>
          <div className="pane-head">
            <span className="pane-title">
              {inputLabel}
              {options.nullInput && <em className="pane-note"> — -n: read only via input/inputs</em>}
            </span>
            <span className="pane-meta">{inputBytes.toLocaleString()} B</span>
            <span className="jq-save-note" role="status">{saveNote}</span>
            <div className="pane-actions">
              {canRestore && (
                <button className="jq-restore" onClick={onRestore} title="Bring back the filter, input and options you had before">
                  <span className="material-symbols-outlined" aria-hidden>undo</span> Restore my input
                </button>
              )}
              <button onClick={() => formatInput(2)} title="Pretty-print the JSON — numbers, strings and repeated keys stay exactly as written">
                Format
              </button>
              <button onClick={() => formatInput(0)} aria-label="Minify" title="Minify the JSON — numbers, strings and repeated keys stay exactly as written">
                <span className="material-symbols-outlined" aria-hidden>compress</span>
              </button>
              <button onClick={() => fileRef.current?.click()} aria-label="Load file" title="Load a local file">
                <span className="material-symbols-outlined" aria-hidden>folder_open</span>
              </button>
              <button onClick={() => void copy(input, 'Input')} aria-label="Copy"><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
              <button onClick={() => replace({ input: '' })} aria-label="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
              <input
                ref={fileRef}
                type="file"
                hidden
                onChange={(e) => {
                  onPickFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </div>
          </div>
          <textarea
            ref={inputRef}
            className="io-area"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              if (examples.some((ex) => ex.input === input)) e.currentTarget.select()
            }}
            placeholder={options.rawInput ? 'raw text, one line per input' : '{"paste": "JSON here"} — multiple documents allowed'}
            spellCheck={false}
          />
        </section>

        <div className="divider" onPointerDown={onDividerDown} role="separator" aria-orientation="vertical" />

        <section className="pane">
          <div className="pane-head">
            <span className="pane-title">Output</span>
            {current && (
              <span className="pane-meta">
                <span className={`exit-chip ${exit!.cls}`}>{exit!.text}</span>
                {isStale && <span className="exit-chip warn">stale</span>}
                {!jq.ready && !jq.fatal && <span>loading jq…</span>}
                {current.ms > 0 && <span>{current.ms < 1 ? '<1' : Math.round(current.ms)} ms</span>}
                <span title="UTF-8 bytes">{outBytes.toLocaleString()} B</span>
              </span>
            )}
            <div className="pane-actions">
              <button onClick={() => void copy(display?.stdout ?? '', 'Output')} disabled={!display?.stdout} aria-label="Copy">
                <span className="material-symbols-outlined" aria-hidden>content_copy</span>
              </button>
              <button
                disabled={!display?.stdout}
                onClick={() => {
                  // -r / -j print text, not JSON — name and type the file to match.
                  const { name, type } = downloadMeta(options)
                  const blob = new Blob([display?.stdout ?? ''], { type: `${type};charset=utf-8` })
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(blob)
                  a.download = name
                  a.click()
                  URL.revokeObjectURL(a.href)
                }}
                title="Download output as a file"
              >
                Download
              </button>
            </div>
          </div>
          <div className="io-area output" tabIndex={0}>
            {jq.fatal ? (
              <div className="stderr-block">Failed to load jq wasm: {jq.fatal}</div>
            ) : !jq.ready && !current ? (
              <div className="empty-note">loading jq…</div>
            ) : (
              <>
                {current?.stderr && (
                  <div className={`stderr-block${current.exitCode !== 0 ? ' err' : ''}`}>{current.stderr}</div>
                )}
                {isStale && (
                  <div className="stale-banner">
                    Showing the output of the last successful run — this run failed before printing anything.
                  </div>
                )}
                {display?.stdout ? (
                  <pre className={`stdout${isStale ? ' stale' : ''}`}>{outputNodes}</pre>
                ) : (
                  current && !current.stderr && <div className="empty-note">— no output —</div>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      <CheatsheetDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} onInsert={insertIntoFilter} />

      <Toast message={toast} />
    </div>
  )
}
