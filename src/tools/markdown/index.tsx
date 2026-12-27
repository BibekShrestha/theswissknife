import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useDraft } from '../../shell/useDraft'
import { shortName } from '../../shell/shortName'
import { useToast, type ToastAction } from '../../shell/useToast'
import { buildHtml, fileBase } from './doc/buildHtml'
import { buildCss, MARGINS, PAPERS, THEMES, type DocSettings } from './doc/docTheme'
import { dataUrl, formatSize, isMarkdown, localizeHtml, markdownRef, MAX_ATTACHMENT, type LocalFile } from './doc/files'
import { absolutizeUrls, FRAME_SANDBOX, frameIsLive, frameScroller, frameSkeleton, scrollFraction, writeFrame } from './doc/frame'
import { disarmHtml } from './doc/links'
import type { MarkdownEditorHandle } from './editor/MarkdownEditor'
import { inlineKatexFonts, loadKatex, loadKatexCss, renderMath } from './render/math'
import { applyDiagrams, pendingDiagrams, renderDiagrams } from './render/mermaid'
import type { Counts } from './render/job'
import type { RenderResult } from './render/render'
import { createRenderRunner } from './render/runner'
import { buildToc } from './render/toc'
import { SAMPLE } from './sample'
import { loadState, saveState, type MdState } from './state/persist'
import './markdown.css'

const MarkdownEditor = lazy(() => import('./editor/MarkdownEditor'))

type Katex = Awaited<ReturnType<typeof loadKatex>>
type Tab = 'edit' | 'preview'

const MAX_FILE = 5 * 1024 * 1024

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/** Shown until the worker's first render arrives. */
const EMPTY: RenderResult = { html: '', headings: [], title: '', hasMath: false, hasMermaid: false, missingFootnotes: [] }
const RENDER_DEBOUNCE_MS = 120
const spawnRenderer = () => new Worker(new URL('./render/render.worker.ts', import.meta.url), { type: 'module' })

/** A document storage had no room for, so a visit to another tool doesn't lose it. */
let unsaved: MdState | null = null

export default function MarkdownTool() {
  const initial = useMemo(() => unsaved ?? loadState(SAMPLE), [])
  const [doc, setDoc] = useState(initial.doc)
  const [settings, setSettings] = useState<DocSettings>(initial.settings)
  const [split, setSplit] = useState(initial.split)
  const [sync, setSync] = useState(initial.sync)
  const [tab, setTab] = useState<Tab>('edit')
  const [setupOpen, setSetupOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [frameReady, setFrameReady] = useState(false)
  const [katex, setKatex] = useState<Katex | null>(null)
  const [katexCss, setKatexCss] = useState('')
  const [diagramTick, setDiagramTick] = useState(0)
  const [diagramsBusy, setDiagramsBusy] = useState(false)
  const [busy, setBusy] = useState<'' | 'html' | 'print'>('')
  const [rendered, setRendered] = useState<{ result: RenderResult, counts: Counts } | null>(null)
  const [renderIssue, setRenderIssue] = useState<{ timedOut: boolean, message: string } | null>(null)
  const [rendering, setRendering] = useState(false)
  // A new key rebuilds the frame; frameGen counts loads of our own document.
  const [frameKey, setFrameKey] = useState(0)
  const [frameGen, setFrameGen] = useState(0)
  // Images and other files the document refers to: memory only (doc/files.ts).
  const [files, setFiles] = useDraft<LocalFile[]>('markdown.files', [])

  const frameRef = useRef<HTMLIFrameElement>(null)
  const editorRef = useRef<MarkdownEditorHandle>(null)
  const workRef = useRef<HTMLElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const attachRef = useRef<HTMLInputElement>(null)
  const scrollLock = useRef<'editor' | 'frame' | null>(null)
  const runnerRef = useRef<ReturnType<typeof createRenderRunner> | null>(null)
  const seqRef = useRef(0)
  const appliedRef = useRef(0)
  const firstRender = useRef(true)
  const rebuilds = useRef(0)
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)

  const set = (patch: Partial<DocSettings>) => setSettings((s) => ({ ...s, ...patch }))

  // ---- persistence (debounced) ------------------------------------------
  const state = useMemo<MdState>(() => ({ doc, settings, split, sync }), [doc, settings, split, sync])
  const latest = useRef(state)
  latest.current = state
  const saved = useRef(state)
  // Only when something changed here: another tab may have saved a newer document.
  const flush = useCallback(() => {
    if (saved.current === latest.current) return
    saved.current = latest.current
    unsaved = saveState(latest.current) ? null : latest.current
  }, [])
  useEffect(() => {
    const timer = setTimeout(flush, 400)
    return () => clearTimeout(timer)
  }, [state, flush])
  // Leaving within the delay must not lose the last keystrokes.
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  // ---- render -------------------------------------------------------------
  // marked runs in a worker with a deadline (render/runner.ts): some inputs
  // make it quadratic and deep nesting overflows its stack, and neither may
  // freeze or crash the tab — the saved document would do it again on load.
  // The preview keeps the last good render while the next one is in flight.
  useEffect(() => {
    const runner = createRenderRunner(spawnRenderer)
    runnerRef.current = runner
    return () => {
      runner.dispose()
      runnerRef.current = null
    }
  }, [])

  useEffect(() => {
    const delay = firstRender.current ? 0 : RENDER_DEBOUNCE_MS
    firstRender.current = false
    const timer = setTimeout(() => {
      const runner = runnerRef.current
      if (!runner) return
      const seq = ++seqRef.current
      setRendering(true)
      void runner.run({ source: doc, highlight: settings.highlight }).then((outcome) => {
        if (seq === seqRef.current) setRendering(false)
        if (!outcome || seq < appliedRef.current) return
        appliedRef.current = seq
        if (outcome.ok) {
          setRendered({ result: outcome.result, counts: outcome.counts })
          setRenderIssue(null)
        } else {
          setRenderIssue({ timedOut: outcome.timedOut, message: outcome.message })
        }
      })
    }, delay)
    return () => clearTimeout(timer)
  }, [doc, settings.highlight])

  const result = rendered?.result ?? EMPTY
  // Words come with the render (counting runs in the worker too); characters are live.
  const counts = { ...(rendered?.counts ?? { words: 0, minutes: 0 }), chars: doc.length }

  useEffect(() => {
    if (!result.hasMath || katex) return
    let live = true
    Promise.all([loadKatex(), loadKatexCss()])
      .then(([k, css]) => { if (live) { setKatex(() => k); setKatexCss(css) } })
      .catch(() => showToast('Math support failed to load'))
    return () => { live = false }
  }, [result.hasMath, katex, showToast])

  // Diagrams on an idle debounce — mermaid layout is far too slow per keystroke.
  useEffect(() => {
    if (!result.hasMermaid) return
    const pending = pendingDiagrams(result.html)
    if (!pending.length) return
    const timer = setTimeout(() => {
      setDiagramsBusy(true)
      renderDiagrams(pending)
        .then(() => setDiagramTick((n) => n + 1))
        .catch(() => showToast('Diagram support failed to load'))
        .finally(() => setDiagramsBusy(false))
    }, 400)
    return () => clearTimeout(timer)
  }, [result, showToast])

  const toc = settings.toc ? buildToc(result.headings, settings.tocDepth) : ''
  const fullBody = useMemo(() => {
    let html = result.html
    if (katex) html = renderMath(html, katex)
    if (result.hasMermaid) html = applyDiagrams(html)
    return toc + html
    // diagramTick: the mermaid cache filled; re-apply it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, katex, toc, diagramTick])
  // The preview points attached files at their blob: URLs.
  const { html: body, missing } = useMemo(() => localizeHtml(fullBody, files, (f) => f.url), [fullBody, files])
  const css =useMemo(() => buildCss(settings), [settings])
  const extraCss = useMemo(() => result.hasMath ? absolutizeUrls(katexCss, location.origin) : '', [result.hasMath, katexCss])
  const title = result.title

  // ---- frame health ---------------------------------------------------------
  // Should a click ever navigate the frame (every link is meant to open in a
  // new tab), the site's CSP turns it into an error page that can no longer
  // be written to or printed. Rebuild it from the skeleton instead.
  const rebuildFrame = useCallback(() => {
    if (rebuilds.current >= 3) return
    rebuilds.current++
    setFrameReady(false)
    setFrameKey((k) => k + 1)
  }, [])

  const onFrameLoad = () => {
    const frame = frameRef.current
    if (!frame) return
    if (frameIsLive(frame)) {
      rebuilds.current = 0
      setFrameReady(true)
      setFrameGen((n) => n + 1)
    } else if (frame.contentDocument?.URL !== 'about:blank') {
      rebuildFrame()
    }
  }

  useEffect(() => {
    if (frameReady && frameRef.current && !writeFrame(frameRef.current, { title, body, css, extraCss })) rebuildFrame()
  }, [frameReady, frameGen, title, body, css, extraCss, rebuildFrame])

  // ---- scroll sync ----------------------------------------------------------
  const syncFrom = useCallback((source: 'editor' | 'frame') => {
    if (!sync || scrollLock.current === (source === 'editor' ? 'frame' : 'editor')) return
    const editor = editorRef.current?.scroller()
    const frame = frameRef.current && frameScroller(frameRef.current)
    if (!editor || !frame) return
    const [from, to] = source === 'editor' ? [editor, frame] : [frame, editor]
    scrollLock.current = source
    to.scrollTop = scrollFraction(from) * (to.scrollHeight - to.clientHeight)
    requestAnimationFrame(() => { scrollLock.current = null })
  }, [sync])

  useEffect(() => {
    const win = frameRef.current?.contentWindow
    if (!frameReady || !win) return
    const onScroll = () => syncFrom('frame')
    win.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      // A frame that navigated away is cross-origin now: touching it throws.
      try { win.removeEventListener('scroll', onScroll) } catch { /* that document is gone anyway */ }
    }
  }, [frameReady, frameGen, syncFrom])

  // ---- splitter ---------------------------------------------------------------
  useEffect(() => {
    if (!dragging) return
    const move = (e: PointerEvent) => {
      const rect = workRef.current?.getBoundingClientRect()
      if (rect) setSplit(Math.min(80, Math.max(20, ((e.clientX - rect.left) / rect.width) * 100)))
    }
    const up = () => setDragging(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [dragging])

  // ---- replacing the document ---------------------------------------------------
  /** The way back from Clear, Sample or an opened file, if the document was the user's own. */
  const undo = (): ToastAction | undefined =>
    doc.trim() && doc !== SAMPLE ? { label: 'Undo', run: () => { setDoc(doc); setFiles(files) } } : undefined

  const replaceDoc = (next: string, message: string) => {
    const action = undo()
    setDoc(next)
    if (action) showToast(message, action)
    else dismissToast()
  }
  const loadSample = () => replaceDoc(SAMPLE, 'Sample loaded')
  const clear = () => {
    replaceDoc('', 'Input cleared')
    editorRef.current?.focus()
  }

  // ---- files ------------------------------------------------------------------
  const openFile = async (file: File | undefined): Promise<boolean> => {
    if (!file) return false
    if (file.size > MAX_FILE) { showToast('That file is over 5 MB — too large to preview comfortably'); return false }
    const text = await file.text()
    if (text.includes('\u0000')) { showToast(`${shortName(file.name)} does not look like a text file`); return false }
    // As the editor will hold it, or taking it in would look like an edit.
    setDoc(text.replace(/\r\n?/g, '\n'))
    return true
  }

  /** With `open`, the first Markdown file opens; everything else is attached. */
  const takeFiles = async (list: File[], at: number | null, open = true) => {
    const main = open ? list.find(isMarkdown) : undefined
    if (main && !await openFile(main)) return
    const said = main ? [`Opened ${shortName(main.name)}`] : []
    const added: LocalFile[] = []
    const tooBig: string[] = []
    for (const file of list) {
      if (file === main) continue
      if (file.size > MAX_ATTACHMENT) { tooBig.push(shortName(file.name)); continue }
      const path = file.webkitRelativePath || file.name
      if (added.some((f) => f.path === path)) continue
      added.push({ path, name: file.name, type: file.type, size: file.size, file, url: URL.createObjectURL(file) })
    }
    if (added.length) {
      // The ones replaced keep their blob: URLs, since Undo may bring them back.
      setFiles([...files.filter((f) => !added.some((a) => a.path === f.path)), ...added])
      said.push(`${main ? 'attached' : 'Attached'} ${added.length === 1 ? shortName(added[0].name) : `${added.length} files`}`)
      // Files the document doesn't mention yet get a reference where they were dropped.
      const refs = main ? [] : added.filter((f) => !doc.includes(f.name) && !doc.includes(encodeURIComponent(f.name))).map(markdownRef)
      if (refs.length) editorRef.current?.insert(refs.join('\n'), at ?? undefined)
    }
    if (tooBig.length) said.push(`${tooBig.join(', ')} ${tooBig.length === 1 ? 'is' : 'are'} over ${MAX_ATTACHMENT / 1024 / 1024} MB — not attached`)
    if (said.length) showToast(said.join(' · '), main && undo())
  }

  const removeFile = (file: LocalFile) => {
    dismissToast()
    URL.revokeObjectURL(file.url)
    setFiles((list) => list.filter((f) => f !== file))
  }

  /** Attached images become data: URLs so the export stays one file; other references stay as written. */
  const inlineImages = async (html: string): Promise<string> => {
    const used = new Set<LocalFile>()
    localizeHtml(html, files, (f, kind) => { if (kind === 'img') used.add(f); return null })
    if (!used.size) return html
    const urls = new Map(await Promise.all([...used].map(async (f) => [f, await dataUrl(f.file)] as const)))
    return localizeHtml(html, files, (f, kind) => kind === 'img' ? urls.get(f) ?? null : null).html
  }

  /** Everything rendered — math and diagrams included — before it leaves the tool. */
  const finalBody = async (): Promise<string> => {
    let html = result.html
    if (result.hasMath) html = renderMath(html, katex ?? await loadKatex())
    if (result.hasMermaid) {
      await renderDiagrams(pendingDiagrams(html))
      html = applyDiagrams(html)
    }
    return toc + html
  }

  const exportHtml = async () => {
    setBusy('html')
    try {
      // The export is a document, not a sheet on a desk: no page guide.
      let docCss = buildCss({ ...settings, pageGuide: false })
      if (result.hasMath) docCss += '\n' + await inlineKatexFonts(katexCss || await loadKatexCss())
      const html = buildHtml({ title, body: await inlineImages(await finalBody()), css: docCss })
      download(new Blob([html], { type: 'text/html;charset=utf-8' }), `${fileBase(title)}.html`)
    } catch (e) {
      showToast((e as Error).message || 'Export failed')
    } finally {
      setBusy('')
    }
  }

  const print = async () => {
    const frame = frameRef.current
    if (!frame?.contentWindow) return
    if (!frameIsLive(frame)) {
      rebuildFrame()
      showToast('The preview was reset — try Print again in a moment')
      return
    }
    setBusy('print')
    try {
      if (tab !== 'preview') setTab('preview')
      if (result.hasMermaid && pendingDiagrams(result.html).length) {
        await renderDiagrams(pendingDiagrams(result.html))
        setDiagramTick((n) => n + 1)
      }
      await nextFrame()
      await nextFrame()
      frame.contentWindow.print()
    } finally {
      setBusy('')
    }
  }

  const saveMd = () => download(new Blob([doc], { type: 'text/markdown;charset=utf-8' }), `${fileBase(title)}.md`)
  const copyHtml = async () => copy(disarmHtml(await finalBody()), 'HTML')

  const remoteImages = /<img src="https?:/i.test(result.html)
  const paper = PAPERS.find((p) => p.id === settings.paper)!

  return (
    <div className="md-app">
      <ToolHeader brand={<><span className="material-symbols-outlined" aria-hidden>markdown</span> Markdown preview<span className="md-brand-more"> &amp; export</span></>} localLabel="local, no-upload">
        <button className={setupOpen ? 'on' : ''} aria-expanded={setupOpen} onClick={() => setSetupOpen((v) => !v)} title="Theme, paper, margins, contents"><span className="material-symbols-outlined" aria-hidden>tune</span><span className="md-btn-label">Page setup</span></button>
        <button onClick={() => void exportHtml()} disabled={busy !== '' || !rendered} title="Download one self-contained .html file"><span className="material-symbols-outlined" aria-hidden>{busy === 'html' ? 'hourglass_top' : 'download'}</span><span className="md-btn-label">Export HTML</span></button>
        <button className="md-primary" onClick={() => void print()} disabled={busy !== '' || !rendered} title="Print, or Save as PDF from the dialog"><span className="material-symbols-outlined" aria-hidden>picture_as_pdf</span><span className="md-btn-label">Print / PDF</span></button>
      </ToolHeader>
      <input ref={fileRef} type="file" accept=".md,.markdown,.mdown,.txt,text/markdown,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; void openFile(f).then((ok) => ok && showToast(`Opened ${shortName(f!.name)}`, undo())); e.target.value = '' }} />
      <input ref={attachRef} type="file" multiple hidden onChange={(e) => { void takeFiles([...e.target.files ?? []], null, false); e.target.value = '' }} />

      {setupOpen && (
        <section className="md-setup" aria-label="Page setup">
          <Field label="Theme">
            <Seg value={settings.theme} onChange={(theme) => set({ theme })} options={THEMES.map((t) => [t.id, t.name, t.note])} />
          </Field>
          <Field label="Paper">
            <div className="md-row">
              <select value={settings.paper} onChange={(e) => set({ paper: e.target.value as DocSettings['paper'] })}>
                {PAPERS.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.width} × {p.height} mm</option>)}
              </select>
              <Seg value={settings.landscape ? 'l' : 'p'} onChange={(v) => set({ landscape: v === 'l' })} options={[['p', 'Portrait'], ['l', 'Landscape']]} />
            </div>
          </Field>
          <Field label="Margins">
            <Seg value={settings.margin} onChange={(margin) => set({ margin })} options={MARGINS.map((m) => [m.id, m.name, `${m.mm} mm`])} />
          </Field>
          <Field label={`Text · ${settings.fontSize}px / ${settings.lineHeight.toFixed(2)}`}>
            <div className="md-row">
              <input type="range" min={11} max={20} step={0.5} value={settings.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} aria-label="Font size" />
              <input type="range" min={1.3} max={2} step={0.05} value={settings.lineHeight} onChange={(e) => set({ lineHeight: Number(e.target.value) })} aria-label="Line height" />
            </div>
          </Field>
          <Field label="Contents">
            <div className="md-row">
              <Check checked={settings.toc} onChange={(toc) => set({ toc })}>Table of contents</Check>
              <select value={settings.tocDepth} disabled={!settings.toc} onChange={(e) => set({ tocDepth: Number(e.target.value) as 2 | 3 | 4 })} aria-label="Contents depth">
                <option value={2}>to h2</option>
                <option value={3}>to h3</option>
                <option value={4}>to h4</option>
              </select>
            </div>
          </Field>
          <Field label="Options">
            <div className="md-checks">
              <Check checked={settings.highlight} onChange={(highlight) => set({ highlight })}>Highlight code</Check>
              <Check checked={settings.linkUrls} onChange={(linkUrls) => set({ linkUrls })}>Print link URLs</Check>
              <Check checked={settings.pageGuide} onChange={(pageGuide) => set({ pageGuide })}>Page guide in preview</Check>
            </div>
          </Field>
          <ul className="md-notes">
            <li><strong>PDF comes from your browser's print dialog.</strong> Pick “Save as PDF” there. Its own header/footer and “background graphics” switches win over ours, and page numbers come from that dialog — browsers don't support CSS page-number boxes yet.</li>
            <li>The page guide marks every {paper.name} page height ({settings.landscape ? 'landscape' : 'portrait'}). It's approximate: a table that won't split pushes everything after it down.</li>
            {files.length > 0 && <li>Attached images are embedded in the exported HTML. Links to other attached files keep their relative path — save the .html next to those files.</li>}
            {result.hasMath && <li>This document has math, so the exported HTML embeds about 300 KB of KaTeX fonts to stay self-contained.</li>}
          </ul>
        </section>
      )}

      <div className="md-tabs" role="tablist" aria-label="View">
        <button role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>Edit</button>
        <button role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'on' : ''} onClick={() => setTab('preview')}>Preview</button>
      </div>

      <main
        id="main-content"
        ref={workRef}
        className={`md-work${dragging ? ' is-dragging' : ''}`}
        data-tab={tab}
        style={{ '--md-split': `${split}%` } as CSSProperties}
      >
        <section className="md-pane md-edit-pane" aria-label="Markdown source">
          <header className="md-pane-head">
            <span className="md-step">01</span><strong>Markdown</strong>
            <span className="md-hint">drop a .md file and its images here</span>
            <span className="md-pane-actions">
              <button className="md-pane-btn md-sample" onClick={loadSample} disabled={doc === SAMPLE} title="Load the sample document">Sample</button>
              <button className="md-pane-btn" onClick={() => fileRef.current?.click()} title="Open a .md file" aria-label="Open a .md file"><span className="material-symbols-outlined" aria-hidden>folder_open</span></button>
              <button className="md-pane-btn" onClick={() => attachRef.current?.click()} title="Attach images or other files the document refers to" aria-label="Attach images or files"><span className="material-symbols-outlined" aria-hidden>add_photo_alternate</span></button>
              <button className="md-pane-btn" onClick={saveMd} title="Save the Markdown source (.md)" aria-label="Save the Markdown source"><span className="material-symbols-outlined" aria-hidden>save</span></button>
              <button className="md-pane-btn" onClick={clear} disabled={!doc} title="Clear" aria-label="Clear"><span className="material-symbols-outlined" aria-hidden>close</span></button>
            </span>
          </header>
          {(files.length > 0 || missing.length > 0) && (
            <div className="md-files" role="group" aria-label="Attached files">
              {files.map((f) => (
                <span className="md-file" key={f.path}>
                  <button className="md-file-name" onClick={() => editorRef.current?.insert(markdownRef(f))} title={`Insert a reference to ${f.path}`}>{f.path}</button>
                  <span className="md-file-size">{formatSize(f.size)}</span>
                  <button className="md-file-x" onClick={() => removeFile(f)} title="Remove" aria-label={`Remove ${f.path}`}><span className="material-symbols-outlined" aria-hidden>close</span></button>
                </span>
              ))}
              {missing.length > 0 && (
                <button className="md-link md-file-missing" onClick={() => attachRef.current?.click()} title={missing.join('\n')}>
                  {missing.length} image{missing.length > 1 ? 's' : ''} not attached — attach…
                </button>
              )}
              <span className="md-file-note">{files.length > 0 ? 'kept in this tab only' : 'relative paths need the files attached'}</span>
            </div>
          )}
          <div className="md-editor">
            <Suspense fallback={<div className="md-loading">Loading editor…</div>}>
              <MarkdownEditor ref={editorRef} value={doc} sample={SAMPLE} onChange={(text) => { dismissToast(); setDoc(text) }} onScroll={() => syncFrom('editor')} onDropFiles={(list, at) => void takeFiles(list, at)} />
            </Suspense>
          </div>
        </section>

        <div
          className="md-gutter"
          role="separator"
          aria-orientation="vertical"
          aria-valuenow={Math.round(split)}
          aria-valuemin={20}
          aria-valuemax={80}
          aria-label="Resize panes"
          tabIndex={0}
          onPointerDown={(e) => { e.preventDefault(); setDragging(true) }}
          onDoubleClick={() => setSplit(50)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setSplit((s) => Math.max(20, s - 2))
            if (e.key === 'ArrowRight') setSplit((s) => Math.min(80, s + 2))
          }}
        />

        <section className="md-pane md-preview-pane" aria-label="Preview">
          <header className="md-pane-head">
            <span className="md-step">02</span><strong>Preview</strong>
            <span className="md-hint">{THEMES.find((t) => t.id === settings.theme)!.name} · {paper.name}{settings.landscape ? ' landscape' : ''}</span>
            {rendering && <span className="md-working">rendering…</span>}
            {diagramsBusy && <span className="md-working">rendering diagrams…</span>}
            <label className="md-sync" title="Scroll the preview with the editor">
              <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Sync scroll
            </label>
            <button className="md-pane-btn" onClick={() => void copyHtml()} title="Copy the rendered HTML" aria-label="Copy the rendered HTML"><span className="material-symbols-outlined" aria-hidden>content_copy</span></button>
          </header>
          {renderIssue && (
            <div className="md-render-issue" role="alert">
              <p>
                <strong>{renderIssue.timedOut ? 'Preview paused.' : 'This document could not be rendered.'}</strong>{' '}
                {renderIssue.timedOut ? renderIssue.message : `The Markdown parser failed (${renderIssue.message}). Very deep nesting — thousands of > or list levels — is the usual cause.`}
                {rendered ? ' The preview, print and export show the last version that rendered.' : ''}
              </p>
              <button className="md-link" onClick={clear}>Clear document</button>
            </div>
          )}
          <iframe
            key={frameKey}
            ref={frameRef}
            className="md-frame"
            title="Document preview"
            sandbox={FRAME_SANDBOX}
            srcDoc={frameSkeleton()}
            onLoad={onFrameLoad}
          />
        </section>
      </main>

      <footer className="md-status">
        <span>{counts.words.toLocaleString()} words</span>
        <span>{counts.chars.toLocaleString()} chars</span>
        <span>~{counts.minutes} min read</span>
        {result.hasMath && <span>{katex ? 'math ✓' : 'loading math…'}</span>}
        {result.hasMermaid && <span>{diagramsBusy ? 'diagrams…' : 'diagrams ✓'}</span>}
        {result.missingFootnotes.length > 0 && <span className="md-warn">footnote{result.missingFootnotes.length > 1 ? 's' : ''} without a definition: {result.missingFootnotes.join(', ')}</span>}
        {missing.length > 0 && <span className="md-warn" title={missing.join('\n')}>{missing.length} local image{missing.length > 1 ? 's' : ''} not attached</span>}
        {remoteImages && <span className="md-warn" title="This site's security policy blocks third-party requests, so remote images show only in the exported HTML">remote images: export only</span>}
        <span className="md-spacer" />
        <span className="md-muted">saved in this browser only</span>
      </footer>

      <Toast message={toast} />
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="md-field"><span className="md-label">{label}</span>{children}</div>
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <label className="md-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}</label>
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: ([T, string] | [T, string, string])[] }) {
  return (
    <div className="md-seg" role="group">
      {options.map(([id, text, title]) => (
        <button key={id} className={value === id ? 'on' : ''} aria-pressed={value === id} title={title} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  )
}
