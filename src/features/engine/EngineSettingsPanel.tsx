import type { ChangeEvent } from 'react'
import { DEPTH_DESCRIPTIONS } from './depths'
import type { EngineStatus, ImportedGame } from '../chess/types'

type EngineSettingsPanelProps = {
  depth: number
  engineStatus: EngineStatus
  game: ImportedGame | null
  analyzing: boolean
  positionAnalyzing: boolean
  loadingSavedAnalysis: boolean
  reviewedDepth: number | null
  savedAnalysisDepth: number | null
  analysisProgress: { done: number; total: number }
  engineError: string
  analysisStorageError: string
  onDepthChange: (depth: number) => void
  onAnalyzeFullGame: () => void
  onStopAnalysis: () => void
}

export function EngineSettingsPanel({
  depth,
  engineStatus,
  game,
  analyzing,
  positionAnalyzing,
  loadingSavedAnalysis,
  reviewedDepth,
  savedAnalysisDepth,
  analysisProgress,
  engineError,
  analysisStorageError,
  onDepthChange,
  onAnalyzeFullGame,
  onStopAnalysis,
}: EngineSettingsPanelProps) {
  return (
    <section className="analysis-card">
      <div className="card-heading">
        <div>
          <span className="section-label">ENGINE ANALYSIS</span>
          <h2>Stockfish 19</h2>
        </div>
        <span className={`engine-badge ${engineStatus}`}>{engineStatus === 'ready' ? 'LOCAL' : engineStatus === 'error' ? 'ERROR' : 'LOADING'}</span>
      </div>
      <div className="engine-settings-row">
        <div className="engine-depth-info">
          <p className="card-description">The selected position is analyzed automatically. Full-game review grades each played move. Your PGN stays on this device.</p>
          <ul className="depth-description">
            <li>Depth {depth}: {DEPTH_DESCRIPTIONS[depth]}</li>
            <li>Depth counts search plies (half-moves).</li>
            <li>Higher depth uses more local CPU and time; runtime depends on your device. No fee.</li>
          </ul>
        </div>
        <div className="engine-review-controls">
          <label className="depth-control">
            <span>Search depth</span>
            <select value={depth} onChange={(event: ChangeEvent<HTMLSelectElement>) => onDepthChange(Number(event.target.value))} disabled={analyzing || positionAnalyzing || loadingSavedAnalysis}>
              <option value={10}>10 · quick</option>
              <option value={12}>12 · balanced</option>
              <option value={16}>16 · deep</option>
              <option value={20}>20 · very deep</option>
            </select>
          </label>
          <button
            type="button"
            className="primary-button analyze-button"
            onClick={onAnalyzeFullGame}
            disabled={!game || game.moves.length === 0 || engineStatus !== 'ready' || analyzing || positionAnalyzing || loadingSavedAnalysis}
          >
            {analyzing ? 'Analyzing…' : reviewedDepth === depth ? 'Reviewed' : reviewedDepth !== null ? `Review at depth ${depth}` : 'Analyze full game'}
            {!analyzing && reviewedDepth !== depth && <span aria-hidden="true">↗</span>}
          </button>
          {loadingSavedAnalysis && <span className="reviewed-depth">Checking for a saved local review…</span>}
          {reviewedDepth !== null && (
            <span className="reviewed-depth">
              Last reviewed at depth {reviewedDepth}{savedAnalysisDepth === reviewedDepth ? ' · saved on this device' : ''}
            </span>
          )}
          {analyzing && (
            <div className="progress-area" aria-live="polite">
              <div className="progress-copy"><span>Analyzing positions</span><span>{analysisProgress.done}/{analysisProgress.total}</span></div>
              <div className="progress-track"><span style={{ width: `${analysisProgress.total ? (analysisProgress.done / analysisProgress.total) * 100 : 0}%` }} /></div>
              <button type="button" className="stop-button" onClick={onStopAnalysis}>Stop analysis</button>
            </div>
          )}
        </div>
      </div>
      {engineError && <p className="error-message" role="alert">{engineError}</p>}
      {analysisStorageError && <p className="error-message" role="alert">{analysisStorageError}</p>}
    </section>
  )
}
