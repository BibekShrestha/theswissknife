import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { flushSync } from 'react-dom'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useDraft } from '../../shell/useDraft'
import { useToast } from '../../shell/useToast'
import {
  compareDigest, decodeKey, digestAll, encodeDigest, hmacAll, utf8,
  type DigestRow, type KeyEncoding, type KeyResult, type OutputEncoding,
} from './hash'
import './hash.css'

const SAMPLE = 'The Swiss Knife — local by design ✓'

interface FileSource { kind: 'file'; name: string; size: number; bytes: Uint8Array<ArrayBuffer> }

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1024 / 1024).toFixed(1)} MiB`
}

export default function HashTool() {
  const [text, setText] = useDraft('hash.text', SAMPLE)
  const [file, setFile] = useDraft<FileSource | null>('hash.file', null)
  const [reading, setReading] = useState(false)
  const [key, setKey] = useState('') // a secret: never a draft
  const [keyEncoding, setKeyEncoding] = useDraft<KeyEncoding>('hash.keyEncoding', 'utf8')
  const [output, setOutput] = useDraft<OutputEncoding>('hash.output', 'hex')
  const [expected, setExpected] = useDraft('hash.expected', '')
  // each result remembers the input it was computed for, so a digest (and a
  // "match") is never shown next to different input while that one hashes
  const [result, setResult] = useState<{ data: Uint8Array; key: KeyResult | null; rows: DigestRow[]; error: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)

  const data = useMemo(() => file ? file.bytes : utf8(text), [file, text])
  const keyResult = useMemo(() => key ? decodeKey(key, keyEncoding) : null, [key, keyEncoding])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const plain = await digestAll(data)
        const macs = keyResult?.bytes && keyResult.bytes.length > 0 ? await hmacAll(keyResult.bytes, data) : []
        if (!cancelled) setResult({ data, key: keyResult, rows: [...plain, ...macs], error: '' })
      } catch (err) {
        if (!cancelled) setResult({ data, key: keyResult, rows: [], error: err instanceof Error ? err.message : String(err) })
      }
    }
    void run()
    return () => { cancelled = true }
  }, [data, keyResult])

  const current = result && result.data === data && result.key === keyResult ? result : null
  const computing = !current
  const error = current?.error ?? ''
  const rows = useMemo(() => current?.rows ?? [], [current])
  const comparison = useMemo(() => compareDigest(expected, rows), [expected, rows])
  const matched = new Set(comparison.status === 'match' ? comparison.matches.map((m) => m.id) : [])

  const openFile = async (picked: File | undefined) => {
    if (!picked) return
    setReading(true)
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer())
      dismissToast()
      setFile({ kind: 'file', name: picked.name, size: picked.size, bytes })
    } catch (err) {
      showToast(`Could not read file: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setReading(false)
    }
  }

  /** Sample and Clear drop the text and any chosen file; Undo brings both back. */
  const replaceInput = (message: string, next: string) => {
    setFile(null)
    setText(next)
    if (file || (text && text !== SAMPLE)) showToast(message, { label: 'Undo', run: () => { setFile(file); setText(text) } })
    else dismissToast()
  }

  const clear = () => {
    flushSync(() => replaceInput('Input cleared', '')) // a file hides the text field
    textRef.current?.focus()
  }

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void openFile(event.dataTransfer.files[0])
  }

  const plainRows = rows.filter((row) => !row.hmac)
  const macRows = rows.filter((row) => row.hmac)
  const keyEmptyBytes = keyResult?.bytes && keyResult.bytes.length === 0

  const renderRows = (list: DigestRow[]) => list.map((row) => {
    const value = encodeDigest(row.bytes, output)
    const isMatch = matched.has(row.id)
    return (
      <div className={`hash-row${isMatch ? ' is-match' : ''}`} key={row.id}>
        <span className="hash-alg">{row.id}{isMatch && <span className="hash-badge">match</span>}</span>
        <code className="hash-value">{value}</code>
        <button onClick={() => void copy(value, row.id)} aria-label={`Copy ${row.id}`} title={`Copy ${row.id}`}><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
      </div>
    )
  })

  return (
    <div className="hash-app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">#</span> Hash &amp; HMAC</>}
        localLabel="WebCrypto · local"
      />

      <main id="main-content" className="hash-main">
        <section className="hash-grid">
          <article className="hash-pane">
            <header>
              <div><span className="hash-step">01</span><strong>Input</strong></div>
              <span>{file ? `${file.name} · ${formatBytes(file.size)}` : `${text.length.toLocaleString()} chars · ${formatBytes(data.length)} UTF-8`}</span>
              <button onClick={() => fileRef.current?.click()} aria-label="Choose file" title="Hash a file"><span className="material-symbols-outlined" aria-hidden>upload_file</span></button>
              <button onClick={() => replaceInput('Sample loaded', SAMPLE)} disabled={!file && text === SAMPLE}>Sample</button>
              <button onClick={clear} disabled={!file && !text} aria-label="Clear" title="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
              <input ref={fileRef} type="file" hidden onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = '' }} />
            </header>
            <div
              className={`hash-drop${dragging ? ' dragging' : ''}`}
              onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={drop}
            >
              {file ? (
                <div className="hash-file">
                  <span className="material-symbols-outlined" aria-hidden>description</span>
                  <strong>{file.name}</strong>
                  <span>{formatBytes(file.size)} · read in this browser, not uploaded</span>
                  <button onClick={() => { dismissToast(); setFile(null) }}>Back to text</button>
                </div>
              ) : (
                <textarea ref={textRef} value={text} onChange={(event) => { dismissToast(); setText(event.target.value) }} onPaste={(event) => { if (text === SAMPLE) event.currentTarget.select() }} spellCheck={false} aria-label="Text to hash" placeholder="Type or paste text (hashed as UTF-8), or drop a file here" />
              )}
              {reading && <div className="hash-reading">Reading file…</div>}
            </div>
          </article>

          <article className="hash-pane hash-side">
            <header><div><span className="hash-step">02</span><strong>HMAC key</strong></div><span>optional</span></header>
            <div className="hash-side-body">
              <div className="hash-seg" role="group" aria-label="Key encoding">
                {(['utf8', 'hex', 'base64'] as const).map((enc) => (
                  <button key={enc} className={keyEncoding === enc ? 'on' : ''} aria-pressed={keyEncoding === enc} onClick={() => setKeyEncoding(enc)}>
                    {enc === 'utf8' ? 'Text' : enc === 'hex' ? 'Hex' : 'Base64'}
                  </button>
                ))}
              </div>
              <input className="hash-input" value={key} onChange={(event) => setKey(event.target.value)} spellCheck={false} autoComplete="off" aria-label="HMAC key" placeholder={keyEncoding === 'utf8' ? 'secret' : keyEncoding === 'hex' ? '0b0b0b…' : 'c2VjcmV0'} />
              {keyResult?.error && <p className="hash-error" role="alert">{keyResult.error}</p>}
              {keyEmptyBytes && <p className="hash-note">Key decodes to zero bytes — enter at least one byte.</p>}
              <p className="hash-note">Enter a key to add HMAC-SHA rows. The key is never stored.</p>

              <div className="hash-step-head"><span className="hash-step">03</span><strong>Compare</strong></div>
              <input className="hash-input" value={expected} onChange={(event) => setExpected(event.target.value)} spellCheck={false} autoComplete="off" aria-label="Expected checksum" placeholder="Paste expected checksum (hex or Base64)" />
              <p className={`hash-compare is-${comparison.status}`} role="status">
                {comparison.status === 'empty' && 'Paste a bare checksum, an AB:CD:… fingerprint or a sha256sum line. Hex is matched case-insensitively.'}
                {comparison.status === 'invalid' && 'Not hex or Base64.'}
                {comparison.status === 'none' && (computing ? 'Hashing…' : error ? 'No digests to compare.' : 'No match against any digest below.')}
                {comparison.status === 'unsupported' && (comparison.usual
                  ? `${comparison.length} ${comparison.encoding === 'hex' ? 'hex digits' : 'Base64 characters'} is the usual length of ${comparison.usual}, which this tool does not compute, so it cannot be compared here.`
                  : `${comparison.length} ${comparison.encoding === 'hex' ? 'hex digits' : 'Base64 characters'} is not the length of any digest below, so it cannot be compared. Check that you pasted the whole checksum.`)}
                {comparison.status === 'match' && `Matches ${comparison.matches.map((m) => `${m.id} (${m.encoding === 'hex' ? 'hex' : 'Base64'})`).join(', ')}`}
              </p>
            </div>
          </article>
        </section>

        <section className="hash-pane hash-results" aria-label="Digests">
          <header>
            <div><span className="hash-step">04</span><strong>Digests</strong></div>
            <div className="hash-seg" role="group" aria-label="Output encoding">
              <button className={output === 'hex' ? 'on' : ''} aria-pressed={output === 'hex'} onClick={() => setOutput('hex')}>Hex</button>
              <button className={output === 'base64' ? 'on' : ''} aria-pressed={output === 'base64'} onClick={() => setOutput('base64')}>Base64</button>
            </div>
          </header>
          {error ? <div className="hash-error" role="alert">{error}</div> : computing ? <div className="hash-note hash-computing" role="status">Computing…</div> : (
            <div className="hash-rows">
              {renderRows(plainRows)}
              {macRows.length > 0 && renderRows(macRows)}
            </div>
          )}
        </section>
      </main>
      <Toast message={toast} />
    </div>
  )
}
