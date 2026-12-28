import { useId, useMemo, useRef, useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { useDraft } from '../../shell/useDraft'
import { Toast } from '../../shell/Toast'
import { useToast } from '../../shell/useToast'
import { createUlidGenerator, encodeUlid } from './ulid'
import { createV7Generator, formatUuid, inspectLines, uuidV4 } from './uuid'
import './uuid.css'

type Mode = 'inspect' | 'generate'
type Kind = 'v4' | 'v7' | 'ulid'

const SAMPLE = [
  'C232AB00-9414-11EC-B3C8-9F6BDECED846',
  '{1EC9414C-232A-6B00-B3C8-9F6BDECED846}',
  'urn:uuid:017f22e2-79b0-7cc3-98c4-dc0c0c07398f',
  '919108f752d143209bacf847db4148a8',
  '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  '00000000-0000-0000-0000-000000000000',
].join('\n')

const KINDS: { id: Kind; label: string; hint: string }[] = [
  { id: 'v4', label: 'UUID v4', hint: '122 random bits' },
  { id: 'v7', label: 'UUID v7', hint: 'Unix ms + monotonic random — sorts by time' },
  { id: 'ulid', label: 'ULID', hint: 'Unix ms + monotonic random, Crockford base32' },
]

const clampCount = (value: number) => Math.min(1000, Math.max(1, Math.round(value) || 1))

export default function UuidTool() {
  const [mode, setMode] = useDraft<Mode>('uuid.mode', 'generate')
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)

  return (
    <div className="uuid-app">
      <ToolHeader
        brand={<><span className="material-symbols-outlined" aria-hidden>fingerprint</span> UUID &amp; ULID</>}
        localLabel="runs locally"
        beforeSwitcher={
          <div className="uuid-tabs" role="tablist" aria-label="Mode">
            <button role="tab" aria-selected={mode === 'generate'} className={mode === 'generate' ? 'on' : ''} onClick={() => setMode('generate')}>Generate</button>
            <button role="tab" aria-selected={mode === 'inspect'} className={mode === 'inspect' ? 'on' : ''} onClick={() => setMode('inspect')}>Inspect</button>
          </div>
        }
      />
      <main id="main-content" className="uuid-main">
        {/* both stay mounted, so a look at the other tab keeps the generated IDs */}
        <div className="uuid-panel" hidden={mode !== 'generate'}><Generate copy={copy} /></div>
        <div className="uuid-panel" hidden={mode !== 'inspect'}><Inspect copy={copy} showToast={showToast} dismissToast={dismissToast} /></div>
      </main>
      <Toast message={toast} />
    </div>
  )
}

type Copy = (text: string, what: string) => Promise<void>

/** Exported for layout.test.ts, which renders it without the shell header. */
export function Generate({ copy }: { copy: Copy }) {
  const v7 = useRef(createV7Generator())
  const ulid = useRef(createUlidGenerator())
  const [kind, setKind] = useDraft<Kind>('uuid.kind', 'v7')
  const [count, setCount] = useDraft('uuid.count', 10)
  const [upper, setUpper] = useDraft('uuid.upper', false)
  const [hyphens, setHyphens] = useDraft('uuid.hyphens', true)
  const make = (nextKind: Kind) => {
    const next = nextKind === 'v4' ? () => uuidV4() : nextKind === 'v7' ? v7.current : ulid.current
    return Array.from({ length: clampCount(count) }, () => next())
  }
  // Not a draft: IDs already copied must not come back looking new.
  const [batch, setBatch] = useState(() => make(kind))
  const [batchKind, setBatchKind] = useState(kind)

  const generate = (nextKind = kind) => {
    setBatch(make(nextKind))
    setBatchKind(nextKind)
  }

  const pickKind = (next: Kind) => {
    setKind(next)
    setUpper(next === 'ulid')
    generate(next)
  }

  const output = useMemo(() => batch.map((bytes) => {
    if (batchKind === 'ulid') {
      const text = encodeUlid(bytes)
      return upper ? text : text.toLowerCase()
    }
    return formatUuid(bytes, { upper, hyphens })
  }).join('\n'), [batch, batchKind, upper, hyphens])

  const hint = KINDS.find((item) => item.id === kind)!.hint
  const hintId = useId()

  return (
    <>
      <section className="uuid-controls" aria-label="Generator settings">
        <div className="uuid-settings">
          <div className="uuid-seg" role="group" aria-label="ID type" aria-describedby={hintId}>
            {KINDS.map((item) => (
              <button key={item.id} className={kind === item.id ? 'on' : ''} aria-pressed={kind === item.id} data-label={item.label} onClick={() => pickKind(item.id)}>{item.label}</button>
            ))}
          </div>
          <label>
            <span>Count</span>
            <input type="number" min={1} max={1000} value={count} onChange={(event) => setCount(Number(event.target.value))} onBlur={() => setCount(clampCount(count))} />
          </label>
          <div className="uuid-seg" role="group" aria-label="Letter case">
            <button className={!upper ? 'on' : ''} aria-pressed={!upper} data-label="lower" onClick={() => setUpper(false)}>lower</button>
            <button className={upper ? 'on' : ''} aria-pressed={upper} data-label="UPPER" onClick={() => setUpper(true)}>UPPER</button>
          </div>
          <label className="uuid-check">
            <input type="checkbox" checked={hyphens} disabled={kind === 'ulid'} onChange={(event) => setHyphens(event.target.checked)} />
            <span>Hyphens</span>
          </label>
        </div>
        <button className="uuid-primary" onClick={() => generate()}>
          <span className="material-symbols-outlined" aria-hidden>refresh</span> Generate
        </button>
        {/* Its own grid row, after the button: the hint's length must never move the button. */}
        <p className="uuid-hint" id={hintId}>{hint}</p>
      </section>

      <article className="uuid-pane">
        <header>
          <strong>{batch.length.toLocaleString()} × {KINDS.find((item) => item.id === batchKind)!.label}</strong>
          <span>crypto.getRandomValues</span>
          <button onClick={() => void copy(output, batch.length === 1 ? 'ID' : `${batch.length} IDs`)} disabled={!output}>
            <span className="material-symbols-outlined" aria-hidden>content_copy</span> Copy all
          </button>
        </header>
        <textarea value={output} readOnly spellCheck={false} aria-label="Generated IDs" wrap="off" />
      </article>
    </>
  )
}

function Inspect({ copy, showToast, dismissToast }: { copy: Copy } & Pick<ReturnType<typeof useToast>, 'showToast' | 'dismissToast'>) {
  const [input, setInput] = useDraft('uuid.input', SAMPLE)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const results = useMemo(() => inspectLines(input), [input])
  const errors = results.filter((result) => 'error' in result).length

  const replaceInput = (message: string, next: string) => {
    setInput(next)
    if (input && input !== SAMPLE) showToast(message, { label: 'Undo', run: () => setInput(input) })
    else dismissToast()
  }

  return (
    <section className="uuid-inspect">
      <article className="uuid-pane">
        <header>
          <strong>IDs</strong>
          <span>one per line · UUID or ULID</span>
          <button onClick={() => replaceInput('Sample loaded', SAMPLE)} disabled={input === SAMPLE}>Sample</button>
          <button onClick={() => { replaceInput('Input cleared', ''); inputRef.current?.focus() }} disabled={!input} aria-label="Clear" title="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
        </header>
        <textarea ref={inputRef} value={input} onChange={(event) => { dismissToast(); setInput(event.target.value) }} onPaste={(event) => { if (input === SAMPLE) event.currentTarget.select() }} spellCheck={false} aria-label="IDs to inspect" wrap="off" placeholder="Paste UUIDs or ULIDs, one per line" />
      </article>

      <div className="uuid-results" aria-live="polite">
        {results.length === 0 && <p className="uuid-empty">Paste a UUID (any case, with or without hyphens, braces or urn:uuid:) or a ULID.</p>}
        {results.length > 0 && <p className="uuid-count">{results.length} line{results.length === 1 ? '' : 's'}{errors ? ` · ${errors} invalid` : ''}</p>}
        {results.map((result) => 'error' in result ? (
          <article key={result.line} className="uuid-card has-error">
            <header><span className="uuid-line">L{result.line}</span><code>{result.input}</code></header>
            <div className="uuid-error" role="alert">{result.error}</div>
          </article>
        ) : (
          <article key={result.line} className="uuid-card">
            <header><span className="uuid-line">L{result.line}</span><strong>{result.summary}</strong></header>
            <dl className="uuid-fields">
              {result.fields.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd><code>{item.value}</code>{item.note && <small>{item.note}</small>}</dd>
                </div>
              ))}
            </dl>
            <dl className="uuid-forms">
              {result.forms.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>
                    <code>{item.value}</code>
                    <button onClick={() => void copy(item.value, item.label)} aria-label={`Copy ${item.label}`} title={`Copy ${item.label}`}>
                      <span className="material-symbols-outlined" aria-hidden>content_copy</span>
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </section>
  )
}
