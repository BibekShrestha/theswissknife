import type { ReactNode } from 'react'
import { openPalette, paletteKeyLabel } from './palette'
import { openSidebar, useSidebarOpen } from './sidebar'
import { SiteControls } from './SiteControls'

interface ToolHeaderProps {
  brand: ReactNode
  localLabel?: string
  /** The tool's mode tabs: after the brand, or a row of their own at 960px and below. */
  beforeSwitcher?: ReactNode
  /** Action buttons, rendered after the spacer. */
  children?: ReactNode
}

/**
 * One 52px row. At 960px and below the sidebar is a drawer, which then holds
 * the home link, GitHub and the theme toggle (theme.css hides them here).
 */
export function ToolHeader({ brand, localLabel, beforeSwitcher, children }: ToolHeaderProps) {
  const sidebarOpen = useSidebarOpen()

  return (
    <header className="shell-toolbar">
      <button type="button" className="shell-menu-toggle" onClick={openSidebar} aria-label="Open tool index" aria-expanded={sidebarOpen} aria-controls="tool-sidebar">
        <span className="material-symbols-outlined" aria-hidden>menu</span>
      </button>
      <div className="shell-tool-identity">
        <h1 className="shell-brand">{brand}</h1>
      </div>
      {localLabel && <span className="shell-local-badge">{localLabel}</span>}
      {beforeSwitcher && <div className="shell-modes">{beforeSwitcher}</div>}
      <div className="spacer" />
      {children}
      <button className="palette-btn" onClick={openPalette} aria-label="Search tools" title="Search tools">
        <span className="material-symbols-outlined" aria-hidden>search</span>
        <span className="palette-btn-label">Search tools…</span>
        <kbd>{paletteKeyLabel()}</kbd>
      </button>
      <SiteControls />
    </header>
  )
}
