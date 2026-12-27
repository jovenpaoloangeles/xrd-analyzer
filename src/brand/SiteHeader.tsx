import type { Theme } from './useTheme';

const HOME = 'https://jovenpaoloangeles.github.io/';
const TOOLS = [
  ['xrd', 'XRD'],
  ['raman', 'Raman'],
  ['uvvis', 'UV–Vis'],
] as const;

interface Props {
  tool: (typeof TOOLS)[number][0];
  description: string;
  theme: Theme;
  onToggleTheme: () => void;
}

export function SiteHeader({ tool, description, theme, onToggleTheme }: Props) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <header className="glass site-header">
      <nav className="site-bar" aria-label="Analyzers">
        <a className="site-home" href={`${HOME}#projects`}>
          <svg viewBox="0 0 256 256" aria-hidden="true">
            <g transform="translate(-24.7 -23.51) scale(1.193)">
              <path fill="currentColor" d="M168 24H212V146A84 84 0 0 1 44 146V134H88V146A40 40 0 0 0 168 146Z" />
              <circle cx="128" cy="152" r="22" fill="hsl(var(--gold))" />
            </g>
          </svg>
          <span>Joven Paolo Angeles</span>
        </a>
        {TOOLS.map(([id, name]) => (
          <a key={id} href={`${HOME}${id}-analyzer/`} aria-current={id === tool ? 'page' : undefined}>{name}<span className="long">&nbsp;Analyzer</span></a>
        ))}
        <button type="button" onClick={onToggleTheme} aria-label={`Switch to ${next} mode`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {theme === 'dark' ? (
              <>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" />
              </>
            ) : (
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            )}
          </svg>
        </button>
      </nav>
      <div className="site-title">
        <h1>{TOOLS.find(([id]) => id === tool)![1]} Analyzer</h1>
        <p>{description}</p>
      </div>
    </header>
  );
}
