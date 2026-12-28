import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useDraft } from '../../shell/useDraft'
import { shortName } from '../../shell/shortName'
import { useToast } from '../../shell/useToast'
import type { DiffError, DiffMode, DiffResult, Segment } from './compute'
import { hasPatch, patchLabels, unifiedPatch } from './patch'
import { buildRows, type Row } from './rows'
import { createDiffRunner } from './runner'
import './diff.css'

const SAMPLE_A = `{
  "name": "swiss-knife",
  "version": "1.4.0",
  "tools": ["jq", "jwt", "regex"],
  "offline": false
}
`
const SAMPLE_B = `{
  "name": "swiss-knife",
  "version": "1.5.0",
  "tools": ["jq", "jwt", "regex", "diff"],
  "offline": true
}
`
interface Docs {
  left: string
  right: string
  names: [string, string]
  /** Sides opened from an empty file: compared as they are, not asked for. */
  emptyFiles: [boolean, boolean]
  /** "Compare with empty" was clicked. */
  againstEmpty: boolean
}
type Side = 'left' | 'right'

const SAMPLE: Docs = { left: SAMPLE_A, right: SAMPLE_B, names: ['original', 'changed'], emptyFiles: [false, false], againstEmpty: false }
/** Either side's: Swap leaves the sample untouched. */
const isSample = (text: string) => text === SAMPLE_A || text === SAMPLE_B

const other = (side: Side): Side => (side === 'left' ? 'right' : 'left')
const put = <T,>(pair: [T, T], side: Side, value: T): [T, T] => (side === 'left' ? [value, pair[1]] : [pair[0], value])

const CONTEXT = 3
const PAGE = 3000

type Layout = 'split' | 'unified'

export default function DiffTool() {
  const [docs, setDocs] = useDraft('diff.docs', SAMPLE)
  const { left, right, names, emptyFiles, againstEmpty } = docs
  // a file is read asynchronously: what it replaces is what is there when it arrives
  const docsNow = useRef(docs)
  docsNow.current = docs
  const [mode, setMode] = useDraft<DiffMode>('diff.mode', 'text')
  const [layout, setLayout] = useDraft<Layout>('diff.layout', 'split')
  const [ignoreWhitespace, setIgnoreWhitespace] = useDraft('diff.ignoreWhitespace', false)
  const [ignoreCase, setIgnoreCase] = useDraft('diff.ignoreCase', false)
  const [result, setResult] = useState<DiffResult | DiffError | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [running, setRunning] = useState(false)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)
  const runnerRef = useRef<ReturnType<typeof createDiffRunner>>(null)

  useEffect(() => {
    const runner = createDiffRunner(() => new Worker(new URL('./diff.worker.ts', import.meta.url), { type: 'module' }))
    runnerRef.current = runner
    return () => runner.dispose()
  }, [])

  const oneSided = !left !== !right
  const needsLeft = !left && !emptyFiles[0]
  const needsRight = !right && !emptyFiles[1]
  const waiting = needsLeft && needsRight
    ? 'Paste or drop text on both sides to compare them.'
    : (needsLeft || needsRight) && !againstEmpty ? `Now add the ${needsLeft ? 'original' : 'changed'} text.` : ''

  useEffect(() => {
    if (waiting) {
      setResult(null)
      setRunning(false)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      setRunning(true)
      void runnerRef.current?.run({ left, right, options: { mode, ignoreWhitespace, ignoreCase } }).then((reply) => {
        if (!live) return
        setResult(reply.result)
        setElapsed(reply.elapsedMs)
        setExpanded(new Set())
        setLimit(PAGE)
        setRunning(false)
      })
    }, 200)
    return () => { live = false; clearTimeout(timer) }
  }, [left, right, mode, ignoreWhitespace, ignoreCase, waiting])

  const diff = result && !('error' in result) ? result : null
  const rows = useMemo(() => (diff ? buildRows(diff, CONTEXT, expanded, layout) : []), [diff, expanded, layout])
  // The patch text is built only when it is copied or downloaded: on a big
  // diff it is megabytes that nobody may ask for.
  const exportable = useMemo(() => (diff ? hasPatch(diff) : false), [diff])
  const buildPatch = () => {
    if (!diff) return ''
    const [labelA, labelB] = patchLabels(names[0], names[1])
    return unifiedPatch(diff, labelA, labelB)
  }
  const identical = diff && diff.added === 0 && diff.removed === 0
  const patchTitle = mode === 'json'
    ? 'No patch in JSON mode: both sides are re-printed with sorted keys, so a patch would apply to neither input'
    : undefined

  const edit = (next: Partial<Docs>) => {
    dismissToast()
    setDocs((now) => {
      const docs = { ...now, ...next }
      // "Compare with empty" is for this one-sided pair, not the next
      return { ...docs, againstEmpty: docs.againstEmpty && !docs.left !== !docs.right }
    })
  }
  /** `lost` is the text being replaced: Undo is offered when it is the visitor's own. */
  const replace = (message: string, next: Partial<Docs>, lost: string) => {
    const before = docsNow.current
    edit(next)
    if (lost && !isSample(lost)) showToast(message, { label: 'Undo', run: () => setDocs(before) })
  }
  /** The first text of the visitor's own also clears the sample on the other side. */
  const startsFresh = (side: Side) => {
    const now = docsNow.current
    return (!now[side] || isSample(now[side])) && isSample(now[other(side)])
  }
  const paste = (side: Side, event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!event.clipboardData.getData('text/plain')) return
    if (isSample(docs[side])) event.currentTarget.select()
    if (startsFresh(side)) edit({ ...SAMPLE, [side]: docs[side], [other(side)]: '' })
  }
  const openFile = (side: Side, text: string, name: string) => {
    const now = docsNow.current
    const kept = startsFresh(side) ? { ...SAMPLE, [other(side)]: '' } : now
    replace(`Opened ${shortName(name)}`, { ...kept, [side]: text, names: put(kept.names, side, name), emptyFiles: put(kept.emptyFiles, side, !text) }, now[side])
  }
  const clear = (side: Side) =>
    replace('Input cleared', { [side]: '', names: put(names, side, SAMPLE.names[side === 'left' ? 0 : 1]), emptyFiles: put(emptyFiles, side, false) }, docs[side])

  const swap = () => edit({ left: right, right: left, names: [names[1], names[0]], emptyFiles: [emptyFiles[1], emptyFiles[0]] })
  const download = () => {
    const url = URL.createObjectURL(new Blob([buildPatch()], { type: 'text/x-diff' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: 'changes.diff' })
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="diff-app">
      <ToolHeader
        brand={<><span className="material-symbols-outlined" aria-hidden>difference</span> Diff</>}
        localLabel="local comparison"
      >
        <button onClick={swap} aria-label="Swap sides" title="Swap original and changed"><span className="material-symbols-outlined" aria-hidden>swap_horiz</span></button>
      </ToolHeader>

      <main id="main-content" className="diff-main">
        <section className="diff-controls" aria-label="Diff settings">
          <Toggle label="Compare as" value={mode} onChange={setMode} options={[['text', 'Text'], ['json', 'JSON']]} />
          <Toggle label="View" value={layout} onChange={setLayout} options={[['split', 'Split'], ['unified', 'Unified']]} />
          {mode === 'text' ? (
            <>
              <label className="diff-check"><input type="checkbox" checked={ignoreWhitespace} onChange={(e) => setIgnoreWhitespace(e.target.checked)} /> Ignore whitespace</label>
              <label className="diff-check"><input type="checkbox" checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} /> Ignore case</label>
            </>
          ) : (
            <p className="diff-hint">Keys are sorted and both sides re-indented, so only values and array order count (1.0 and 1 are the same number). No patch export: it would describe the re-printed documents, not your input.</p>
          )}
        </section>

        <section className="diff-inputs">
          <InputPane step="01" title="Original" name={names[0]} value={left} onChange={(text) => edit({ left: text })} onPaste={(event) => paste('left', event)} onClear={() => clear('left')} onFile={(text, name) => openFile('left', text, name)} onError={showToast}>
            <button onClick={() => replace('Sample loaded', SAMPLE, [left, right].find((text) => text && !isSample(text)) ?? '')} disabled={left === SAMPLE_A && right === SAMPLE_B} title="Fill both sides with a sample">Sample</button>
          </InputPane>
          <InputPane step="02" title="Changed" name={names[1]} value={right} onChange={(text) => edit({ right: text })} onPaste={(event) => paste('right', event)} onClear={() => clear('right')} onFile={(text, name) => openFile('right', text, name)} onError={showToast} />
        </section>

        <section className={`diff-output${result && 'error' in result ? ' has-error' : ''}`} aria-label="Differences">
          <header>
            <div><span className="diff-step">03</span><strong>Differences</strong></div>
            {diff && !identical && <span className="diff-stats"><b className="diff-add">+{diff.added.toLocaleString()}</b> <b className="diff-del">−{diff.removed.toLocaleString()}</b> lines</span>}
            <span className="diff-time">{running ? 'comparing…' : diff ? `${elapsed < 1 ? '<1' : Math.round(elapsed)} ms` : ''}</span>
            <button onClick={() => void copy(buildPatch(), 'Patch')} disabled={!exportable} title={patchTitle ?? 'Copy as a unified diff (diff -u)'}><span className="material-symbols-outlined" aria-hidden>content_copy</span> Patch</button>
            <button onClick={download} disabled={!exportable} aria-label="Download patch" title={patchTitle ?? 'Download changes.diff'}><span className="material-symbols-outlined" aria-hidden>download</span></button>
          </header>
          <div className={waiting ? 'diff-waiting' : undefined}>
            <span role="status">{waiting}</span>
            {waiting && oneSided && <button onClick={() => setDocs((now) => ({ ...now, againstEmpty: true }))}>Compare with empty</button>}
          </div>
          {result && 'error' in result && <div className="diff-error" role="alert">{result.error}</div>}
          {diff?.notes.map((note) => <div className="diff-note" key={note}>{note}</div>)}
          {identical && <div className="diff-same">No differences{mode === 'json' ? ' — the two documents hold the same data.' : '.'}</div>}
          {diff && !identical && (
            <div className={`diff-grid diff-${layout}`} role="table" aria-label={layout === 'split' ? 'Differences: original line, original text, changed line, changed text' : 'Differences: original line, changed line, change, text'}>
              {rows.slice(0, limit).map((row, i) => (
                <DiffRow key={i} row={row} diff={diff} layout={layout} onExpand={(id) => setExpanded(new Set([...expanded, id]))} />
              ))}
              {rows.length > limit && (
                <div className="diff-wide" role="row"><div className="diff-wide" role="cell"><button className="diff-more" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, rows.length - limit).toLocaleString()} more of {(rows.length - limit).toLocaleString()} rows</button></div></div>
              )}
            </div>
          )}
        </section>
      </main>
      <Toast message={toast} />
    </div>
  )
}

function Toggle<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="diff-toggle-wrap">
      <span>{label}</span>
      <div className="diff-toggle" role="group" aria-label={label}>
        {options.map(([id, text]) => <button key={id} className={value === id ? 'on' : ''} aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}
      </div>
    </div>
  )
}

interface InputPaneProps {
  step: string
  title: string
  name: string
  value: string
  onChange: (value: string) => void
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  onClear: () => void
  onFile: (text: string, name: string) => void
  onError: (message: string) => void
  /** Extra header buttons. */
  children?: ReactNode
}

function InputPane({ step, title, name, value, onChange, onPaste, onClear, onFile, onError, children }: InputPaneProps) {
  const [over, setOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const load = async (file: File | undefined) => {
    if (!file) return
    try {
      onFile(await file.text(), file.name)
    } catch {
      onError(`Could not read ${shortName(file.name)}`)
    }
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    void load(event.dataTransfer.files[0])
  }
  const lines = value ? value.split(/\r\n|\r|\n/).length - (/(\r\n|\r|\n)$/.test(value) ? 1 : 0) : 0

  return (
    <article className={`diff-pane${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
      <header>
        <div><span className="diff-step">{step}</span><strong>{title}</strong></div>
        <span title={name}>{name} · {lines.toLocaleString()} lines</span>
        <button onClick={() => fileRef.current?.click()} aria-label={`Open file as ${title.toLowerCase()}`} title="Open a file (or drop one here)"><span className="material-symbols-outlined" aria-hidden>folder_open</span></button>
        {children}
        <button onClick={() => { onClear(); areaRef.current?.focus() }} disabled={!value} aria-label={`Clear ${title.toLowerCase()}`} title="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
        <input ref={fileRef} type="file" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = '' }} />
      </header>
      <textarea ref={areaRef} value={value} onChange={(e) => onChange(e.target.value)} onPaste={onPaste} spellCheck={false} aria-label={`${title} text`} placeholder="Paste text or drop a file" wrap="off" />
    </article>
  )
}

function Line({ text, inline }: { text: string; inline?: Segment[] }): ReactNode {
  if (!inline) return text || '​'
  return inline.map(([part, changed], i) => (changed ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>))
}

function DiffRow({ row, diff, layout, onExpand }: { row: Row; diff: DiffResult; layout: Layout; onExpand: (id: number) => void }) {
  if (row.kind === 'fold') {
    return (
      <div className="diff-wide" role="row">
        <div className="diff-wide" role="cell">
          <button className="diff-fold" onClick={() => onExpand(row.id)}><span className="material-symbols-outlined" aria-hidden>unfold_more</span> {row.count.toLocaleString()} unchanged lines</button>
        </div>
      </div>
    )
  }
  const eol = (side: 'a' | 'b', i: number | null) => (i !== null && diff[side].noEol && i === diff[side].lines.length - 1 && diff.a.noEol !== diff.b.noEol ? <em className="diff-noeol"> no newline at end</em> : null)
  const cellA = row.a === null ? null : <><Line text={diff.a.lines[row.a]} inline={row.kind === 'change' ? diff.inlineA[row.a] : undefined} />{eol('a', row.a)}</>
  const cellB = row.b === null ? null : <><Line text={diff.b.lines[row.b]} inline={row.kind === 'change' ? diff.inlineB[row.b] : undefined} />{eol('b', row.b)}</>

  if (layout === 'split') {
    const tone = (i: number | null, kind: string) => (row.kind === 'equal' ? '' : i === null ? ' is-empty' : ` is-${kind}`)
    return (
      <div className="diff-row" role="row">
        <span role="cell" className={`diff-num${tone(row.a, 'del')}`}>{row.a === null ? '' : row.a + 1}</span>
        <span role="cell" className={`diff-code${tone(row.a, 'del')}`}>{cellA}</span>
        <span role="cell" className={`diff-num${tone(row.b, 'add')}`}>{row.b === null ? '' : row.b + 1}</span>
        <span role="cell" className={`diff-code${tone(row.b, 'add')}`}>{cellB}</span>
      </div>
    )
  }
  const tone = row.kind === 'equal' ? '' : row.a !== null ? ' is-del' : ' is-add'
  return (
    <div className={`diff-row${tone}`} role="row">
      <span role="cell" className="diff-num">{row.a === null ? '' : row.a + 1}</span>
      <span role="cell" className="diff-num">{row.b === null ? '' : row.b + 1}</span>
      <span role="cell" className="diff-sign" aria-label={row.kind === 'equal' ? 'unchanged' : row.a !== null ? 'removed' : 'added'}>{row.kind === 'equal' ? ' ' : row.a !== null ? '−' : '+'}</span>
      <span role="cell" className="diff-code">{row.a !== null ? cellA : cellB}</span>
    </div>
  )
}
