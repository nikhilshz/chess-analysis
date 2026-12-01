import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ChessComGamesPanel } from './ChessComGamesPanel'

type PgnImportPanelProps = {
  hidden?: boolean
  pgn: string
  error: string
  openedChessComGames: ReadonlySet<string>
  onChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onLoadChessComGame: (pgn: string, url: string) => void
}

export function PgnImportPanel({
  hidden = false,
  pgn,
  error,
  openedChessComGames,
  onChange,
  onSubmit,
  onLoadChessComGame,
}: PgnImportPanelProps) {
  const [pgnImportExpanded, setPgnImportExpanded] = useState(false)
  const [chessComUsername, setChessComUsername] = useState('')
  const pgnImportOpen = pgnImportExpanded || Boolean(error)
  const hasChessComUsername = Boolean(chessComUsername.trim())

  return (
    <div className="game-import-page" hidden={hidden}>
      <ChessComGamesPanel
        openedGames={openedChessComGames}
        onUsernameChange={setChessComUsername}
        onLoadGame={(game) => onLoadChessComGame(game.pgn, game.url)}
      />
      {error && hasChessComUsername && <p className="error-message" role="alert">{error}</p>}
      {!hasChessComUsername && (
        <section className="pgn-card">
          <button
            type="button"
            className="card-heading pgn-import-toggle"
            aria-expanded={pgnImportOpen}
            aria-controls="pgn-import-content"
            onClick={() => setPgnImportExpanded((open) => error ? true : !open)}
          >
            <span>
              <span className="section-label">IMPORT GAME</span>
              <span className="pgn-import-title">Paste your PGN</span>
            </span>
            <span className="pgn-import-actions">
              <span className="pgn-tag">.PGN</span>
              <span className={`pgn-import-chevron ${pgnImportOpen ? 'open' : ''}`} aria-hidden="true">⌄</span>
            </span>
          </button>
          {pgnImportOpen && (
            <div id="pgn-import-content" className="pgn-import-content">
              <form onSubmit={onSubmit}>
                <textarea
                  className="pgn-input"
                  value={pgn}
                  onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
                  placeholder={'[Event "Game"]\n\n1. e4 e5 2. Nf3 Nc6'}
                  spellCheck={false}
                  aria-label="PGN notation"
                />
                {error && <p className="error-message" role="alert">{error}</p>}
                <button type="submit" className="primary-button">Load game <span aria-hidden="true">→</span></button>
              </form>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
