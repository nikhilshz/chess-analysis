type HomeLandingProps = {
  view: 'home' | 'openings'
  onOpenFreeAnalysis: () => void
  onOpenPgnAnalysis: () => void
  onOpenings: () => void
}

export function HomeLanding({ view, onOpenFreeAnalysis, onOpenPgnAnalysis, onOpenings }: HomeLandingProps) {
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>{view === 'home' ? 'Your chess, your way.' : 'Learn chess openings.'}</h1>
          <p className="subtitle">
            {view === 'home'
              ? 'Choose a way to explore, review, or learn with your local chess engine.'
              : 'Browse opening families and load a line to study it with your local Stockfish engine.'}
          </p>
        </div>
      </section>

      {view === 'home' && (
        <section className="home-options" aria-label="Choose an analysis mode">
          <button type="button" className="home-option" onClick={onOpenFreeAnalysis}>
            <span className="home-option-icon" aria-hidden="true">♟</span>
            <span className="section-label">PLAY & ANALYZE</span>
            <strong>Open analysis</strong>
            <span>Make moves for both sides and get instant engine feedback.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="home-option" onClick={onOpenPgnAnalysis}>
            <span className="home-option-icon" aria-hidden="true">↗</span>
            <span className="section-label">REVIEW A GAME</span>
            <strong>Analyze your game with PGN</strong>
            <span>Paste a game, find inaccuracies, mistakes, and missed chances.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="home-option" onClick={onOpenings}>
            <span className="home-option-icon" aria-hidden="true">⌕</span>
            <span className="section-label">LEARN & STUDY</span>
            <strong>Learn openings</strong>
            <span>Browse opening lines and explore variations on the board.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
        </section>
      )}
    </>
  )
}
