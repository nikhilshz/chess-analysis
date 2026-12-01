type HomeLandingProps = {
  view: 'home' | 'openings'
  onOpenFreeAnalysis: () => void
  onOpenPgnAnalysis: () => void
  onOpenings: () => void
}

export function HomeLanding({ view, onOpenFreeAnalysis, onOpenPgnAnalysis, onOpenings }: HomeLandingProps) {
  return (
    <>
      {view === 'home' && <section className="page-heading">
        <div>
          <h1>Free for all.</h1>
          <p className="subtitle">
            Explore, review, or learn with your local chess engine.
          </p>
        </div>
      </section>}

      {view === 'home' && (
        <section className="home-options" aria-label="Choose an analysis mode">
          <button type="button" className="home-option" onClick={onOpenPgnAnalysis}>
            <span className="home-option-icon" aria-hidden="true">↗</span>
            <span className="section-label">REVIEW A GAME</span>
            <strong>Analyze your game</strong>
            <span>Find recent Chess.com games or import a PGN to uncover mistakes and missed chances.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="home-option" onClick={onOpenFreeAnalysis}>
            <span className="home-option-icon" aria-hidden="true">♟</span>
            <span className="section-label">PLAY & ANALYZE</span>
            <strong>Open analysis</strong>
            <span>Make moves for both sides and get instant engine feedback.</span>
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
