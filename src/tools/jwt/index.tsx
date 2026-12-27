import { useState } from 'react'
import { ToolHeader } from '../../shell/ToolHeader'
import { useCopy } from '../../shell/useCopy'
import { Toast } from '../../shell/Toast'
import { useToast } from '../../shell/useToast'
import DecodeView from './DecodeView'
import GenerateView from './GenerateView'
import './jwt.css'

type Mode = 'decode' | 'generate'

export default function JwtTool() {
  const [mode, setMode] = useState<Mode>('decode')
  const { toast, showToast, dismissToast } = useToast()
  const copy = useCopy(showToast)

  return (
    <div className="jwt-app">
      <ToolHeader
        brand={<><span className="tool-mark-accent">JWT</span> {mode === 'decode' ? 'decoder' : 'generator'}</>}
        beforeSwitcher={
          <>
            <div className="jwt-tabs" role="tablist" aria-label="Mode">
              <button role="tab" aria-selected={mode === 'decode'} className={mode === 'decode' ? 'on' : ''} onClick={() => setMode('decode')}>
                Decode
              </button>
              <button role="tab" aria-selected={mode === 'generate'} className={mode === 'generate' ? 'on' : ''} onClick={() => setMode('generate')}>
                Generate
              </button>
            </div>
            <span className="jwt-privacy"><span className="material-symbols-outlined" aria-hidden>lock</span> runs locally — tokens & keys never leave your browser</span>
          </>
        }
      />

      {/* both views stay mounted so switching tabs never loses state; one
          <main> landmark wraps them so the page has a single #main-content */}
      <main id="main-content" className="jwt-main">
        <div className={mode === 'decode' ? '' : 'jwt-hidden'}>
          <DecodeView onCopy={copy} showToast={showToast} dismissToast={dismissToast} />
        </div>
        <div className={mode === 'generate' ? '' : 'jwt-hidden'}>
          <GenerateView onCopy={copy} />
        </div>
      </main>

      <Toast message={toast} />
    </div>
  )
}
