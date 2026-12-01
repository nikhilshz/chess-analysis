import type { AppTheme, AppView, EngineStatus } from '../features/chess/types'

type AppHeaderProps = {
  activeView: AppView
  engineStatus: EngineStatus
  theme: AppTheme
  onSelectView: (view: AppView) => void
  onToggleTheme: () => void
}

export function AppHeader({ activeView, engineStatus, theme, onSelectView, onToggleTheme }: AppHeaderProps) {
  return (
    <header className={`topbar ${activeView === 'free' || activeView === 'pgn' ? 'has-mode-heading' : ''}`}>
      <a className="brand" href="#home" aria-label="NIKCHESS home" onClick={(event) => { event.preventDefault(); onSelectView('home') }}>
        <span className="brand-mark">♞</span>
        <span>NIK<span className="brand-light">CHESS</span></span>
      </a>
      {(activeView === 'free' || activeView === 'pgn') && (
        <div className="active-mode-heading">
          <strong>{activeView === 'free' ? 'Open analysis' : 'Analyze your game with PGN'}</strong>
          <span>
            {activeView === 'free'
              ? 'Play either side and get move-by-move Stockfish feedback.'
              : 'Paste a PGN to review moves and find missed chances.'}
          </span>
        </div>
      )}
      <div className="topbar-actions">
        {activeView !== 'home' && (
          <nav className="mode-nav" aria-label="Analysis modes">
            {activeView !== 'free' && <button type="button" className="mode-nav-button" onClick={() => onSelectView('free')}>Open analysis</button>}
            {activeView !== 'pgn' && <button type="button" className="mode-nav-button" onClick={() => onSelectView('pgn')}>Analyze your game</button>}
            {activeView !== 'openings' && <button type="button" className="mode-nav-button" onClick={() => onSelectView('openings')}>Learn openings</button>}
          </nav>
        )}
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
