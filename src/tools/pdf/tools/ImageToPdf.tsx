import { useState } from 'react'
import { FileDropzone } from '../components/FileDropzone'
import { SortableFileList } from '../components/SortableFileList'
import { ProcessedPdfActions } from '../components/ProcessedPdfActions'
import { ErrorText } from '../components/ErrorText'
import { describeError, PdfInputError } from '../lib/errors'
import { readBytes } from '../lib/files'
import { embeddable, IMAGE_SIZES } from '../lib/shrink'
import { formatSize } from '../lib/utils'
import { runPdfJob } from '../runner'
import { OptionGroup } from '../components/OptionGroup'
import { SubtoolHeader } from '../components/SubtoolHeader'

const IMAGE_ACCEPT = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
}

/** Larger than the other tools take, since a size below can shrink the image before it reaches the PDF. */
const MAX_IMAGE_BYTES = 200 * 1024 * 1024

export function ImageToPdf() {
  const [files, setFiles] = useState<File[]>([])
  const [edge, setEdge] = useState<number | null>(null)
  const [processing, setProcessing] = useState(false)
  const [result, setResult] = useState<{ bytes: Uint8Array; files: File[]; edge: number | null } | null>(null)
  const [error, setError] = useState('')

  async function handleConvert() {
    if (files.length === 0) return
    setProcessing(true)
    setResult(null)
    setError('')

    try {
      // one at a time: a decoded photo takes far more memory than its file
      const inputs: { name: string; bytes: Uint8Array }[] = []
      for (const file of files) {
        const original = await readBytes(file)
        try {
          inputs.push({ name: file.name, bytes: await embeddable(original, edge) })
        } catch {
          throw new PdfInputError(`${file.name} could not be read as an image.`)
        }
      }
      setResult({ bytes: await runPdfJob('image-to-pdf', { inputs }), files, edge })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div>
      <SubtoolHeader icon="photo_library" color="#059669" title="Image to PDF" description="One page per image, in the order listed — drag to rearrange" />

      <FileDropzone files={files} onFilesChange={setFiles} accept={IMAGE_ACCEPT} maxSize={MAX_IMAGE_BYTES} label="Drop images here" description="PNG, JPG, or WebP" />
      <SortableFileList files={files} onFilesChange={setFiles} />

      <OptionGroup label="Image size" value={edge} onChange={setEdge} options={IMAGE_SIZES} />
      <p className="pdf-form-hint">
        {edge === null
          ? 'Images go in at full size. Pick a smaller size to shrink large ones.'
          : `Images longer than ${edge} px on a side are scaled down and re-compressed, unless that would take more space; the rest are left as they are. Each page is the size of its image.`}
      </p>

      <button className="pdf-action-btn" disabled={files.length === 0 || processing} onClick={handleConvert}>
        <span className="material-symbols-outlined pdf-spinner" aria-hidden="true" style={{ display: processing ? 'inline-flex' : 'none' }}>progress_activity</span>
        {processing ? 'Converting...' : `Convert ${files.length} image${files.length !== 1 ? 's' : ''} to PDF`}
      </button>

      <ErrorText message={error} />

      {/* shown only for the files, order and size it was made from */}
      {result && result.files === files && result.edge === edge && (
        <>
          <div className="pdf-file-info">
            <span className="material-symbols-outlined" aria-hidden="true" style={{ color: 'var(--pdf-muted)' }}>storage</span>
            <span>{formatSize(files.reduce((sum, f) => sum + f.size, 0))} of images → {formatSize(result.bytes.length)} PDF</span>
          </div>
          <ProcessedPdfActions fileName="images.pdf" outputBytes={result.bytes} />
        </>
      )}
    </div>
  )
}
