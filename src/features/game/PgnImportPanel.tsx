import type { ChangeEvent, FormEvent } from 'react'

type PgnImportPanelProps = {
  pgn: string
  error: string
  onChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

export function PgnImportPanel({ pgn, error, onChange, onSubmit }: PgnImportPanelProps) {
  return (
    <form className="pgn-card" onSubmit={onSubmit}>
      <div className="card-heading">
        <div>
          <span className="section-label">IMPORT GAME</span>
          <h2>Paste your PGN</h2>
        </div>
        <span className="pgn-tag">.PGN</span>
      </div>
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
  )
}
