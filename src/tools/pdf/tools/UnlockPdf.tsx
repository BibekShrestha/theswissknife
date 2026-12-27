import { useState } from 'react'
import { FileDropzone, FileList } from '../components/FileDropzone'
import { ProcessedPdfActions } from '../components/ProcessedPdfActions'
import { ErrorText } from '../components/ErrorText'
import { useJobResult } from '../components/useJobResult'
import { readBytes } from '../lib/files'
import { runPdfJob } from '../runner'
import { SubtoolHeader } from '../components/SubtoolHeader'

export function UnlockPdf() {
  const [files, setFiles] = useState<File[]>([])
  const [password, setPassword] = useState('')
  const { run, running: processing, result, error } = useJobResult<{ bytes: Uint8Array; note?: string }>([files[0], password])

  async function handleUnlock() {
    if (files.length === 0) return
    await run(async () => runPdfJob('unlock', { bytes: await readBytes(files[0]), password }))
  }

  return (
    <div>
      <SubtoolHeader icon="lock_open" color="#db2777" title="Unlock PDF" description="Remove password from a protected PDF" />

      <FileDropzone files={files} onFilesChange={setFiles} maxFiles={1} multiple={false} />
      <FileList files={files} onFilesChange={setFiles} />

      <div className="pdf-form-group">
        <label className="pdf-form-label" htmlFor="pdf-unlock-password">Current password</label>
        <input id="pdf-unlock-password" className="pdf-text-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter the PDF password" />
        <p className="pdf-form-hint">The output PDF will not be password protected. Leave the password empty for a PDF that opens without one but restricts printing or editing.</p>
      </div>

      <button className="pdf-action-btn" disabled={files.length === 0 || processing} onClick={handleUnlock}>
        <span className="material-symbols-outlined pdf-spinner" aria-hidden="true" style={{ display: processing ? 'inline-flex' : 'none' }}>progress_activity</span>
        {processing ? 'Unlocking...' : 'Unlock PDF'}
      </button>

      <ErrorText message={error} />

      {result && (
        <>
          {result.note && <p className="pdf-notes">{result.note}</p>}
          <ProcessedPdfActions fileName="unlocked.pdf" outputBytes={result.bytes} />
        </>
      )}
    </div>
  )
}
