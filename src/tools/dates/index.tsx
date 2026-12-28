import { useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useDraft, useFragment } from '../../shell/useDraft'
import { useToast } from '../../shell/useToast'
import { Durations } from './Durations'
import { Converter } from './Converter'
import { readHash, type HashState } from './share'
import './dates.css'

type Tab = 'convert' | 'durations'

export default function DatesTool() {
  // A link pasted into an open tab reloads that tab's state.
  const { linked, show } = useFragment('dates', (hash) => readHash(hash).tab !== null, (hash) => {
    const next = readHash(hash)
    if (!next.tab) return
    dismissToast()
    setInitial(next)
    setTab(next.tab)
    setGeneration((g) => g + 1)
  })
  const [initial, setInitial] = useState<HashState>(() => readHash(linked ?? ''))
  const [tab, setTab] = useDraft<Tab>('dates.tab', 'convert', initial.tab ?? undefined)
  const [generation, setGeneration] = useState(0)
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)

  const converterInitial = initial.tab === 'convert' ? initial.converter : {}
  const durationsInitial = initial.tab === 'durations' ? initial.durations : {}

  return (
    <div className="dates-app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">TZ</span> Dates &amp; time zones</>}
        localLabel="computed locally"
        beforeSwitcher={
          <div className="dates-tabs" role="tablist" aria-label="Mode">
            <button role="tab" aria-selected={tab === 'convert'} className={tab === 'convert' ? 'on' : ''} onClick={() => setTab('convert')}>Convert</button>
            <button role="tab" aria-selected={tab === 'durations'} className={tab === 'durations' ? 'on' : ''} onClick={() => setTab('durations')}>Durations</button>
          </div>
        }
      >
        <button onClick={() => void copy(window.location.href, 'Link')}>Copy link</button>
      </ToolHeader>

      <main id="main-content" className="dates-main">
        <div hidden={tab !== 'convert'} role="tabpanel" aria-label="Convert">
          <Converter key={`c${generation}`} initial={converterInitial} active={tab === 'convert'} show={show} copy={copy} />
        </div>
        <div hidden={tab !== 'durations'} role="tabpanel" aria-label="Durations">
          <Durations key={`d${generation}`} initial={durationsInitial} active={tab === 'durations'} show={show} copy={copy} showToast={showToast} dismissToast={dismissToast} />
        </div>
      </main>
      <Toast message={toast} />
    </div>
  )
}
