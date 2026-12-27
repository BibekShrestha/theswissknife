import { useState } from 'react'
import { FileDropzone } from '../components/FileDropzone'
import { SortableFileList } from '../components/SortableFileList'
import { ProcessedPdfActions } from '../components/ProcessedPdfActions'
import { ErrorText } from '../components/ErrorText'
import { useJobResult } from '../components/useJobResult'
import { readBytes } from '../lib/files'
import { runPdfJob } from '../runner'
import { SubtoolHeader } from '../components/SubtoolHeader'

export function MergePdf() {
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState(0)
  // every change to the files or their order sets a new array
  const { run, running: processing, result, error } = useJobResult<{ bytes: Uint8Array; notes: string[] }>([files])

  async function handleMerge() {
    if (files.length < 2) return
    setProgress(0)
    await run(async (replaced) => {
      const inputs = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await readBytes(f) })))
      return runPdfJob('merge', { inputs }, { onProgress: (done) => !replaced() && setProgress((done / files.length) * 100) })
    })
  }

  return (
    <div>
      <SubtoolHeader icon="merge" color="#dc2626" title="Merge PDF" description="Combine PDFs into one document — drag the files into the order you want" />

      <FileDropzone files={files} onFilesChange={setFiles} />
      <SortableFileList files={files} onFilesChange={setFiles} />
      <p className="pdf-form-hint">
        Links, bookmarks, form fields, page labels, attachments and accessibility tags of every file are kept. Title, author, XMP metadata and viewer
        settings come from the first file; those of the others are not carried over.
      </p>

      <button className="pdf-action-btn" disabled={files.length < 2 || processing} onClick={handleMerge}>
        <span className="material-symbols-outlined pdf-spinner" aria-hidden="true" style={{ display: processing ? 'inline-flex' : 'none' }}>progress_activity</span>
        {processing ? 'Merging...' : files.length < 2 ? 'Select at least 2 PDFs' : `Merge ${files.length} PDFs`}
      </button>

      {progress > 0 && processing && (
        <div className="pdf-progress">
          <div className="pdf-progress-bar">
            <div className="pdf-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="pdf-progress-label"><span>Processing...</span><span>{Math.round(progress)}%</span></div>
        </div>
      )}

      <ErrorText message={error} />

      {result && (
        <>
          {result.notes.length > 0 && (
            <ul className="pdf-notes">
              {result.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          )}
          <ProcessedPdfActions fileName="merged.pdf" outputBytes={result.bytes} />
        </>
      )}
    </div>
  )
}
