import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { Move } from 'chess.js'
import { formatCandidateScore, formatEvaluation, GRADE_SYMBOLS, MOVE_GRADES } from '../analysis/scoring'
import type {
  CandidateMove,
  EngineStatus,
  Evaluation,
  Exploration,
  ImportedGame,
  MoveGrade,
  MoveInsight,
  OpeningEntry,
  ReviewTab,
} from '../chess/types'

type EngineLine = {
  candidate: CandidateMove
  san: string
  pvSan: string[]
}

type PlayerAccuracy = {
  accuracy: number | null
  moves: number
}

type AccuracySummary = {
  white: PlayerAccuracy
  black: PlayerAccuracy
  overall: number | null
}

type EngineReviewProps = {
  game: ImportedGame | null
  visibleEngineLines: EngineLine[]
  positionAnalyzing: boolean
  currentEvaluation?: Evaluation
  showMoreLines: boolean
  setShowMoreLines: Dispatch<SetStateAction<boolean>>
  handleSuggestedMove: (move: string) => void
  analyzing: boolean
  exploration: Exploration | null
  boardSide: 'w' | 'b'
  engineStatus: EngineStatus
  describeEngineLine: (index: number) => string
  currentMove: Move | null
  currentMoveInsight?: MoveInsight
  whitePlayerName: string
  blackPlayerName: string
  playedMoveExplanation: string
  bestMoveExplanation: string
  gameResultLabel: string | null
  completedOpening: OpeningEntry | null
  openOpeningLibrary: (name?: string) => void
}

type MovesReviewProps = {
  game: ImportedGame | null
  selectedPly: number
  moveListRef: RefObject<HTMLDivElement | null>
  goToPly: (ply: number) => void
  evaluations: Record<number, Evaluation>
  moveInsights: Record<number, MoveInsight>
}

type AccuracyReviewProps = {
  game: ImportedGame | null
  whitePlayerName: string
  blackPlayerName: string
  accuracySummary: AccuracySummary
  gradeCounts: Record<MoveGrade, number>
  navigateToGrade: (grade: MoveGrade) => void
}

type ReviewPanelProps = {
  activeReviewTab: ReviewTab
  setActiveReviewTab: (tab: ReviewTab) => void
  engine: EngineReviewProps
  moves: MovesReviewProps
  accuracy: AccuracyReviewProps
}

export function ReviewPanel({ activeReviewTab, setActiveReviewTab, engine, moves, accuracy }: ReviewPanelProps) {
  const {
    game, visibleEngineLines, positionAnalyzing,
    currentEvaluation, showMoreLines, setShowMoreLines, handleSuggestedMove, analyzing, exploration,
    boardSide, engineStatus, describeEngineLine, currentMove,
    currentMoveInsight, whitePlayerName, blackPlayerName, playedMoveExplanation, gameResultLabel,
    bestMoveExplanation, completedOpening, openOpeningLibrary,
  } = engine
  const { selectedPly, moveListRef, goToPly, evaluations, moveInsights } = moves
  const { accuracySummary, gradeCounts, navigateToGrade } = accuracy
  return (
        <aside className="review-panel">
          <nav className="review-tabs" aria-label="Game review sections">
            {([
              ['engine', 'Engine analysis'],
              ['moves', 'All moves'],
              ['accuracy', 'Accuracy'],
            ] as const).map(([tab, label]) => (
              <button
                type="button"
                key={tab}
                className={`review-tab ${activeReviewTab === tab ? 'active' : ''}`}
                aria-pressed={activeReviewTab === tab}
                onClick={() => setActiveReviewTab(tab)}
              >
                {label}
              </button>
            ))}
          </nav>

          <section className="review-tab-content engine-review-tab" hidden={activeReviewTab !== 'engine'}>
            <section className="top-lines-section" aria-label="Top engine lines for this position">
              <div className="list-heading">
                <span className="section-label">TOP ENGINE LINES FOR THIS POSITION</span>
                <span className="muted">{currentEvaluation ? `depth ${currentEvaluation.depth}` : positionAnalyzing ? 'Analyzing…' : 'Waiting for evaluation'}</span>
              </div>
              <div className="top-lines">
                {Array.from({ length: showMoreLines ? 6 : 3 }, (_, index) => {
                  const line = visibleEngineLines[index]
                  const engineLineIndex = index
                  const lineRank = index + 1
                  return (
                    <button
                      type="button"
                      className={`top-line ${line ? '' : 'top-line-placeholder'}`}
                      key={index}
                      onClick={() => line && handleSuggestedMove(line.candidate.move)}
                      disabled={!line || analyzing || positionAnalyzing || Boolean(exploration && boardSide !== currentEvaluation?.sideToMove)}
                      title={line ? 'Play this engine move on the board' : 'Engine line is being evaluated'}
                    >
                      <span className={`line-rank line-rank-${lineRank}`}>{lineRank}</span>
                      <strong>{line?.san ?? '—'}</strong>
                      <span className="line-score">{line ? formatCandidateScore(line.candidate) : '—'}</span>
                      <span className="line-pv">{line?.pvSan.slice(1, 5).join(' ') ?? ' '}</span>
                      <span className="line-reason">{describeEngineLine(engineLineIndex)}</span>
                    </button>
                  )
                })}
              </div>
              <button
                type="button"
                className="next-lines-button"
                onClick={() => setShowMoreLines((showing) => !showing)}
                disabled={!game || engineStatus !== 'ready' || analyzing || positionAnalyzing}
                aria-expanded={showMoreLines}
              >
                {showMoreLines ? 'Show top 3 engine lines' : 'Show more engine lines'}
              </button>
            </section>

            <div className="current-move-quality" aria-live="polite">
              <span className="section-label">PLAYED MOVE QUALITY</span>
              {currentMove ? (
                currentMoveInsight ? (
                  <div className="move-quality-result">
                    <span className={`grade-badge grade-${currentMoveInsight.grade.toLowerCase()}`}>
                      {GRADE_SYMBOLS[currentMoveInsight.grade]} {currentMoveInsight.grade}
                    </span>
                    <span>{currentMove.color === 'w' ? whitePlayerName : blackPlayerName} played {currentMove.san}</span>
                  </div>
                ) : (
                  <span className="move-quality-pending">{playedMoveExplanation}</span>
                )
              ) : (
                <span className="move-quality-pending">{playedMoveExplanation}</span>
              )}
              {currentMoveInsight && (
                <div className="move-quality-explanations">
                  <div className="move-quality-subsection">
                    <strong>Played move</strong>
                    <span>{playedMoveExplanation}</span>
                  </div>
                  <div className="move-quality-subsection">
                    <strong>Best move</strong>
                    <span>{bestMoveExplanation}</span>
                  </div>
                </div>
              )}
            </div>

            {gameResultLabel && (
              <div className="game-result-card">
                <span className="section-label">GAME RESULT</span>
                <strong>{gameResultLabel}</strong>
              </div>
            )}
            {completedOpening && (
              <div className="opening-finish">
                <span>You played <strong>{completedOpening.name}</strong>.</span>
                <a href="#opening-library" onClick={(event) => { event.preventDefault(); openOpeningLibrary(completedOpening.name) }}>Explore its variations →</a>
              </div>
            )}
          </section>

          <section className="review-tab-content moves-review-tab" hidden={activeReviewTab !== 'moves'}>
            <div className="move-list-section">
              <div className="list-heading">
                <span className="section-label">PLAYED MOVES</span>
                <span className="muted">{game ? `${Math.ceil(game.moves.length / 2)} moves` : 'No game loaded'}</span>
              </div>
              {game ? (
                <div className="move-list" ref={moveListRef}>
                  <button
                    type="button"
                    className={`move-item start-item ${selectedPly === 0 ? 'selected' : ''}`}
                    onClick={() => goToPly(0)}
                  >
                    <span>Start position</span>
                    <span className="move-evaluation">{formatEvaluation(evaluations[0])}</span>
                  </button>
                  {game.moves.map((move, index) => {
                    const ply = index + 1
                    const moveNumber = Math.floor(index / 2) + 1
                    const side = move.color === 'w' ? 'White' : 'Black'
                    return (
                      <button
                        type="button"
                        className={`move-item ${selectedPly === ply ? 'selected' : ''}`}
                        key={`${ply}-${move.san}`}
                        data-ply={ply}
                        title={moveInsights[ply] ? `${moveInsights[ply].grade} · ${moveInsights[ply].accuracy.toFixed(1)}% accuracy · ${moveInsights[ply].centipawnLoss} cp loss` : undefined}
                        onClick={() => goToPly(ply)}
                      >
                        <span className="move-number">{move.color === 'w' ? `${moveNumber}.` : `${moveNumber}...`}</span>
                        <span className="move-san" aria-label={`${side} ${move.san}`}>{move.san}</span>
                        {moveInsights[ply] && (
                          <span className={`grade-badge grade-${moveInsights[ply].grade.toLowerCase()}`}>
                            {GRADE_SYMBOLS[moveInsights[ply].grade]} {moveInsights[ply].grade}
                          </span>
                        )}
                        <span className="move-evaluation">{formatEvaluation(evaluations[ply])}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="empty-lines">Moves from your PGN will appear here.</p>
              )}
            </div>
          </section>

          <section className="review-tab-content accuracy-review-tab" hidden={activeReviewTab !== 'accuracy'}>
            {game ? (
              <div className="game-results">
                <span className="section-label">ACCURACY BY PLAYER</span>
                <p className="accuracy-note">White and Black are scored separately from their own analyzed moves.</p>
                <div className="accuracy-grid">
                  <div>
                    <span>{whitePlayerName}</span>
                    <strong>{accuracySummary.white.accuracy === null ? '—' : `${accuracySummary.white.accuracy.toFixed(1)}%`}</strong>
                    <small>{accuracySummary.white.moves} analyzed moves</small>
                  </div>
                  <div>
                    <span>{blackPlayerName}</span>
                    <strong>{accuracySummary.black.accuracy === null ? '—' : `${accuracySummary.black.accuracy.toFixed(1)}%`}</strong>
                    <small>{accuracySummary.black.moves} analyzed moves</small>
                  </div>
                  <div>
                    <span>Game average</span>
                    <strong>{accuracySummary.overall === null ? '—' : `${accuracySummary.overall.toFixed(1)}%`}</strong>
                    <small>{accuracySummary.white.moves + accuracySummary.black.moves} analyzed moves</small>
                  </div>
                </div>
                <div className="grade-counts">
                  {MOVE_GRADES.map((grade) => (
                    <button className="grade-count" key={grade} onClick={() => navigateToGrade(grade)} disabled={gradeCounts[grade] === 0}>
                      <span className={`grade-dot grade-${grade.toLowerCase()}`} />
                      <span>{grade}</span>
                      <strong>{gradeCounts[grade]}</strong>
                    </button>
                  ))}
                </div>
                <p className="analysis-disclaimer">Move labels are based on Stockfish evaluation loss. Book labels match a small built-in opening-line set; brilliant moves are heuristic sacrifice detections.</p>
              </div>
            ) : (
              <p className="empty-lines">Load a PGN to see accuracy for both players.</p>
            )}
          </section>

        </aside>
  )
}
