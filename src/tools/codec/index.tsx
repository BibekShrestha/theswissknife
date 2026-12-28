import { useMemo, useRef } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useDraft } from '../../shell/useDraft'
import { useToast } from '../../shell/useToast'
import { codecs, convertCodec, utf8ByteLength, type CodecDirection, type CodecId } from './codec'
import './codec.css'

const SAMPLE = 'The Swiss Knife — local by design ✓'

export default function CodecTool() {
  const [codec, setCodec] = useDraft<CodecId>('codec.codec', 'base64')
  const [direction, setDirection] = useDraft<CodecDirection>('codec.direction', 'encode')
  const [input, setInput] = useDraft('codec.input', SAMPLE, undefined, (text) => convertCodec(codec, 'decode', text).value)
  // the sample's text after Swap: still not the visitor's own
  const [swapped, setSwapped] = useDraft('codec.swapped', '')
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const result = useMemo(() => convertCodec(codec, direction, input), [codec, direction, input])
  const selected = codecs.find((item) => item.id === codec)!

  const untouched = input === SAMPLE || input === swapped

  const swap = () => {
    if (result.error) return
    dismissToast()
    if (untouched) setSwapped(result.value)
    setInput(result.value)
    setDirection((value) => value === 'encode' ? 'decode' : 'encode')
  }

  const replaceInput = (message: string, next: string) => {
    setInput(next)
    if (input && !untouched) showToast(message, { label: 'Undo', run: () => setInput(input) })
    else dismissToast()
  }

  return (
    <div className="codec-app">
      <ToolHeader
        brand={<><span className="material-symbols-outlined" aria-hidden>swap_horiz</span> Codec studio</>}
        localLabel="local text conversion"
      />

      <main id="main-content" className="codec-main">
        <section className="codec-controls" aria-label="Codec settings">
          <label>
            <span>Codec</span>
            <select value={codec} onChange={(event) => setCodec(event.target.value as CodecId)}>
              {codecs.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select>
          </label>
          <div className="codec-direction" role="group" aria-label="Conversion direction">
            <button className={direction === 'encode' ? 'on' : ''} aria-pressed={direction === 'encode'} onClick={() => setDirection('encode')}>Encode</button>
            <button className={direction === 'decode' ? 'on' : ''} aria-pressed={direction === 'decode'} onClick={() => setDirection('decode')}>Decode</button>
          </div>
          <p>{selected.hint}</p>
        </section>

        <section className="codec-panes">
          <article className="codec-pane">
            <header>
              <div><span className="codec-step">01</span><strong>Input</strong></div>
              <span>{input.length.toLocaleString()} chars · {utf8ByteLength(input).toLocaleString()} B</span>
              <button onClick={() => replaceInput('Sample loaded', SAMPLE)} disabled={input === SAMPLE}>Sample</button>
              <button onClick={() => { replaceInput('Input cleared', ''); inputRef.current?.focus() }} disabled={!input} aria-label="Clear" title="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
            </header>
            <textarea ref={inputRef} value={input} onChange={(event) => { dismissToast(); setInput(event.target.value) }} onPaste={(event) => { if (untouched) event.currentTarget.select() }} spellCheck={false} aria-label="Codec input" placeholder="Paste text here" />
          </article>

          <button className="codec-swap" onClick={swap} disabled={Boolean(result.error)} aria-label="Use output as input and reverse direction"><span className="material-symbols-outlined" aria-hidden>swap_horiz</span></button>

          <article className={`codec-pane${result.error ? ' has-error' : ''}`}>
            <header>
              <div><span className="codec-step">02</span><strong>Output</strong></div>
              {!result.error && <span>{result.value.length.toLocaleString()} chars · {utf8ByteLength(result.value).toLocaleString()} B</span>}
              <button onClick={() => void copy(result.value, 'Output')} disabled={!result.value || Boolean(result.error)} aria-label="Copy"><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
            </header>
            {result.error ? <div className="codec-error" role="alert">{result.error}</div> : <textarea value={result.value} readOnly spellCheck={false} aria-label="Codec output" placeholder="Converted output appears here" />}
            {result.warning && <p className="codec-warning" role="status">{result.warning}</p>}
          </article>
        </section>
      </main>
      <Toast message={toast} />
    </div>
  )
}
