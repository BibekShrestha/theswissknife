import { useState } from 'react'
import { FileDropzone, FileList } from '../components/FileDropzone'
import { ProcessedPdfActions } from '../components/ProcessedPdfActions'
import { ErrorText } from '../components/ErrorText'
import { useJobResult } from '../components/useJobResult'
import { readBytes } from '../lib/files'
import { runPdfJob } from '../runner'
import { formatSize } from '../lib/utils'
import { SubtoolHeader } from '../components/SubtoolHeader'

export function CompressPdf() {
  const [files, setFiles] = useState<File[]>([])
  const { run, running: processing, result, error } = useJobResult<{ bytes: Uint8Array; originalSize: number }>([files[0]])

  async function handleCompress() {
    if (files.length === 0) return
    await run(async () => {
      const bytes = await readBytes(files[0])
      const originalSize = bytes.length // a run empties the array it is given
      return { bytes: await runPdfJob('compress', { bytes }), originalSize }
    })
  }

  const savedPct = result
    ? Math.round((1 - result.bytes.length / result.originalSize) * 100)
    : 0

  return (
    <div>
      <SubtoolHeader icon="compress" color="#2563eb" title="Compress PDF" description="Re-save with compressed object streams — lossless; images are not recompressed, so savings vary" />

      <FileDropzone files={files} onFilesChange={setFiles} maxFiles={1} multiple={false} />
      <FileList files={files} onFilesChange={setFiles} />

      <button className="pdf-action-btn" disabled={files.length === 0 || processing} onClick={handleCompress}>
        <span className="material-symbols-outlined pdf-spinner" aria-hidden="true" style={{ display: processing ? 'inline-flex' : 'none' }}>progress_activity</span>
        {processing ? 'Compressing...' : 'Compress PDF'}
      </button>

      <ErrorText message={error} />

      {result && (
        <>
          <div className="pdf-file-info">
            <span className="material-symbols-outlined" aria-hidden="true" style={{ color: 'var(--pdf-muted)' }}>storage</span>
            <span>{formatSize(result.originalSize)} → {formatSize(result.bytes.length)}</span>
            {savedPct > 0 ? (
              <span style={{ color: 'var(--ok)', fontWeight: 600, marginLeft: 'auto' }}>−{savedPct}%</span>
            ) : (
              <span style={{ color: 'var(--pdf-muted)', marginLeft: 'auto' }}>No smaller — keep your original</span>
            )}
          </div>
          <ProcessedPdfActions fileName="compressed.pdf" outputBytes={result.bytes} />
        </>
      )}
    </div>
  )
}
