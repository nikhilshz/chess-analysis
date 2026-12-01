import type { AppTheme, AppView, EngineStatus } from '../features/chess/types'

type AppHeaderProps = {
  activeView: AppView
  engineStatus: EngineStatus
  theme: AppTheme
  accountLabel: string
  accountDisabled: boolean
  onSelectView: (view: AppView) => void
  onToggleTheme: () => void
  onOpenAccount: () => void
}

export function AppHeader({ activeView, engineStatus, theme, accountLabel, accountDisabled, onSelectView, onToggleTheme, onOpenAccount }: AppHeaderProps) {
  const hasModeHeading = activeView !== 'home'
  return (
    <header className={`topbar ${hasModeHeading ? 'has-mode-heading' : ''}`}>
      <a className="brand" href="#home" aria-label="NIKCHESS home" onClick={(event) => { event.preventDefault(); onSelectView('home') }}>
        <span className="brand-mark">♞</span>
        <span>NIK<span className="brand-light">CHESS</span></span>
      </a>
      {hasModeHeading && (
        <div className="active-mode-heading">
          <strong>
            {activeView === 'free'
              ? 'Open analysis'
              : activeView === 'pgn'
                ? 'Analyze your game'
                : 'Learn chess openings'}
          </strong>
          <span>
            {activeView === 'free'
              ? 'Play either side and get move-by-move Stockfish feedback.'
              : activeView === 'pgn'
                ? 'Find recent public games or import a PGN for a complete review.'
                : 'Browse opening families and load a line to study it with your local Stockfish engine.'}
          </span>
        </div>
      )}
      <div className="topbar-actions">
        <nav className="mode-nav" aria-label="Analysis modes">
          {([
            ['pgn', 'Analyze your game'],
            ['free', 'Open analysis'],
            ['openings', 'Learn openings'],
          ] as const).map(([view, label]) => (
            <button
              type="button"
              key={view}
              className={`mode-nav-button ${activeView === view ? 'active' : ''}`}
              aria-current={activeView === view ? 'page' : undefined}
              onClick={() => onSelectView(view)}
            >
              {label}
            </button>
          ))}
        </nav>
        <button type="button" className="account-button" onClick={onOpenAccount} disabled={accountDisabled}>
          {accountLabel}
        </button>
        <button
          type="button"
          className="theme-toggle"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        >
          {theme === 'light' ? '☾' : '☀'}
        </button>
        <div className={`engine-indicator ${engineStatus}`}>
          <span className="status-dot" />
          {engineStatus === 'ready' ? 'Stockfish ready' : engineStatus === 'error' ? 'Engine error' : 'Starting Stockfish'}
        </div>
      </div>
    </header>
  )
}
