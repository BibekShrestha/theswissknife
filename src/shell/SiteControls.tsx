import { useTheme } from './theme'

/** The GitHub link and theme toggle: in the landing header, the tool toolbar and the drawer's foot. */
export function SiteControls() {
  const [theme, toggleTheme] = useTheme()
  return (
    <>
      <a href="https://github.com/BibekShrestha/theswissknife" target="_blank" rel="noreferrer" className="shell-gh-link" aria-label="View The Swiss Knife on GitHub">
        <span className="material-symbols-outlined" aria-hidden>code</span>
        <span>GitHub</span>
      </a>
      <button className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
        <span className="material-symbols-outlined" aria-hidden>{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span>
      </button>
    </>
  )
}
