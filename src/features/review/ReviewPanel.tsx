import { Fragment, useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Move } from 'chess.js'
import { formatCandidateScore, formatEvaluation, GRADE_COLORS, GRADE_SYMBOLS } from '../analysis/scoring'
import type {
  CandidateMove,
  AnalysisVariationNode,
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
  gradeCounts: Record<MoveGrade, number>
}

type AccuracySummary = {
  white: PlayerAccuracy
  black: PlayerAccuracy
}

type EngineReviewProps = {
  game: ImportedGame | null
  depth: number
  setDepth: Dispatch<SetStateAction<number>>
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
  analysisProgress: { done: number; total: number }
  loadingSavedAnalysis: boolean
  reviewedDepth: number | null
  savedAnalysisDepth: number | null
  analysisStorageError: string
  engineError: string
  onAnalyzeFullGame: () => void
  onStopAnalysis: () => void
}

type MovesReviewProps = {
  game: ImportedGame | null
  selectedPly: number
  moveListRef: RefObject<HTMLDivElement | null>
  goToPly: (ply: number) => void
  onFirst: () => void
  onLast: () => void
  onNext: () => void
  onPrevious: () => void
  evaluations: Record<number, Evaluation>
  moveInsights: Record<number, MoveInsight>
  analysisVariations: Record<number, AnalysisVariationNode[]>
  onResumeAnalysisVariation: (anchorPly: number, moves: Move[]) => void
  expandedVariations: Record<string, boolean>
  onToggleAnalysisVariation: (key: string) => void
}

type AccuracyReviewProps = {
  game: ImportedGame | null
  whitePlayerName: string
  blackPlayerName: string
  accuracySummary: AccuracySummary
  navigateToGrade: (grade: MoveGrade) => void
}

type ReviewPanelProps = {
  activeReviewTab: ReviewTab
  setActiveReviewTab: (tab: ReviewTab) => void
  engine: EngineReviewProps
  moves: MovesReviewProps
  accuracy: AccuracyReviewProps
}

const ACCURACY_GRADE_ORDER: MoveGrade[] = [
  'Brilliant', 'Great', 'Book', 'Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder',
]

function EvaluationTrend({
  game,
  evaluations,
  moveInsights,
}: {
  game: ImportedGame
  evaluations: Record<number, Evaluation>
  moveInsights: Record<number, MoveInsight>
}) {
  const maxScore = 500
  const positionsCount = Math.max(game.positions.length - 1, 1)
  const points = game.positions.flatMap((_, ply) => {
    const evaluation = evaluations[ply]
    if (!evaluation) return []
    const centipawns = evaluation.mate === null
      ? evaluation.centipawns
      : Math.sign(evaluation.mate) * maxScore
    if (centipawns === null) return []
    const score = Math.max(-maxScore, Math.min(maxScore, centipawns))
    return [{
      ply,
      x: 8 + (ply / positionsCount) * 584,
      y: 56 - (score / maxScore) * 48,
      color: moveInsights[ply] ? GRADE_COLORS[moveInsights[ply].grade] : 'var(--muted)',
    }]
  })

  return (
    <div className="accuracy-trend">
      <svg viewBox="0 0 600 112" role="img" aria-label="Evaluation through the game, with White's advantage above the center line">
        <line x1="8" y1="56" x2="592" y2="56" className="accuracy-trend-baseline" />
        {points.length > 1 && (
          <polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
            className="accuracy-trend-line"
          />
        )}
        {points.map(({ ply, x, y, color }) => (
          <circle key={ply} cx={x} cy={y} r="4" fill={color} />
        ))}
        {!points.length && (
          <text x="300" y="60" textAnchor="middle" className="accuracy-trend-empty">
            Analyze the full game to see evaluation
          </text>
        )}
      </svg>
    </div>
  )
}

function AnalysisVariationNodes({
  anchorPly,
  nodes,
  path,
  onResume,
  expandedVariations,
  toggleVariation,
  activeVariationMoves,
}: {
  anchorPly: number
  nodes: AnalysisVariationNode[]
  path: Move[]
  onResume: (anchorPly: number, moves: Move[]) => void
  expandedVariations: Record<string, boolean>
  toggleVariation: (key: string) => void
  activeVariationMoves: Move[]
}) {
  return (
    <div className="analysis-variation-branches">
      {nodes.map((node) => {
        const line: Move[] = []
        let lastNode = node
        let linePath = path
        while (lastNode) {
          line.push(lastNode.move)
          linePath = [...linePath, lastNode.move]
          if (lastNode.children.length !== 1) break
          lastNode = lastNode.children[0]
        }
        const startPly = anchorPly + path.length
        const collapsedRowMoveCount = startPly % 2 === 0 ? 2 : 1
        const branchKey = `${anchorPly}:${[...path, node.move].map((move) => move.lan).join('.')}`
        const isExpanded = Boolean(expandedVariations[branchKey])
        const hasContinuation = line.length > collapsedRowMoveCount || lastNode.children.length > 1
        const visibleLine = isExpanded ? line : line.slice(0, collapsedRowMoveCount)
        const rowCount = Math.ceil(((startPly % 2) + visibleLine.length) / 2)

        return (
          <div className="analysis-variation-branch" key={node.move.lan}>
            <div className="analysis-variation-line">
              {Array.from({ length: rowCount }, (_, pairIndex) => {
                const turnStart = (Math.floor(startPly / 2) + pairIndex) * 2
                const whiteIndex = turnStart - startPly
                const blackIndex = whiteIndex + 1
                const whiteMove = whiteIndex >= 0 && whiteIndex < visibleLine.length ? visibleLine[whiteIndex] : undefined
                const blackMove = blackIndex >= 0 && blackIndex < visibleLine.length ? visibleLine[blackIndex] : undefined
                const moveNumber = Math.floor(turnStart / 2) + 1
                const renderMove = (rowMove: Move | undefined, rowIndex: number) => {
                  if (!rowMove) return <span className="move-pair-empty" key={`empty-${pairIndex}`} aria-hidden="true" />
                  const movePath = [...path, ...line.slice(0, rowIndex + 1)]
                  const isSelected = activeVariationMoves.length === movePath.length
                    && activeVariationMoves.every((move, index) => move.lan === movePath[index].lan)

                  return (
                    <span className="move-variation-move-cell" key={`${rowIndex}-${rowMove.lan}`}>
                      <button
                        type="button"
                        className={`move-variation-move ${isSelected ? 'selected' : ''}`}
                        aria-label={`Resume variation at ${rowMove.san}`}
                        aria-current={isSelected ? 'step' : undefined}
                        title={`Resume analysis line: ${movePath.map((item) => item.san).join(' ')}`}
                        onClick={() => onResume(anchorPly, movePath)}
                      >
                        {rowMove.san}
                      </button>
                      {rowIndex === 0 && hasContinuation && (
                        <button
                          type="button"
                          className="move-variation-toggle"
                          aria-label={isExpanded ? 'Collapse variation' : 'Expand variation'}
                          aria-expanded={isExpanded}
                          onClick={() => toggleVariation(branchKey)}
                        >
                          {isExpanded ? '−' : '+'}
                        </button>
                      )}
                    </span>
                  )
                }

                return (
                  <div className="move-pair analysis-variation-pair" key={turnStart}>
                    <span className="move-number">{whiteMove ? `${moveNumber}.` : `${moveNumber}...`}</span>
                    {renderMove(whiteMove, whiteIndex)}
                    {renderMove(blackMove, blackIndex)}
                  </div>
                )
              })}
            </div>
            {isExpanded && lastNode.children.length > 1 && (
              <AnalysisVariationNodes
                anchorPly={anchorPly}
                nodes={lastNode.children}
                path={linePath}
                onResume={onResume}
                expandedVariations={expandedVariations}
                toggleVariation={toggleVariation}
                activeVariationMoves={activeVariationMoves}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ReviewPanel({ activeReviewTab, setActiveReviewTab, engine, moves, accuracy }: ReviewPanelProps) {
  const {
    game, depth, setDepth, visibleEngineLines, positionAnalyzing,
    currentEvaluation, showMoreLines, setShowMoreLines, handleSuggestedMove, analyzing, exploration,
    boardSide, engineStatus, describeEngineLine, currentMove,
    currentMoveInsight, whitePlayerName, blackPlayerName, playedMoveExplanation, gameResultLabel,
    bestMoveExplanation, completedOpening, openOpeningLibrary,
    analysisProgress, loadingSavedAnalysis, reviewedDepth, savedAnalysisDepth,
    analysisStorageError, engineError, onAnalyzeFullGame, onStopAnalysis,
  } = engine
  const {
    selectedPly, moveListRef, goToPly, evaluations, moveInsights,
    analysisVariations, onResumeAnalysisVariation,
    expandedVariations, onToggleAnalysisVariation,
  } = moves
  const { accuracySummary, navigateToGrade } = accuracy
  const lastVariationAnchor = Object.entries(analysisVariations)
    .filter(([, nodes]) => nodes.length > 0)
    .reduce((lastAnchor, [anchor]) => Math.max(lastAnchor, Number(anchor)), -1)
  const movePairCount = Math.max(
    Math.ceil((game?.moves.length ?? 0) / 2),
    Math.floor(lastVariationAnchor / 2) + 1,
  )
  useEffect(() => {
    if (activeReviewTab !== 'moves') return
    const selectedMove = exploration
      ? moveListRef.current?.querySelector<HTMLElement>('.move-variation-move.selected')
      : moveListRef.current?.querySelector<HTMLElement>(`[data-ply="${selectedPly}"]`)
    selectedMove?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeReviewTab, exploration, moveListRef, selectedPly])

  return (
        <aside className="review-panel">
          <div className="review-move-navigation" aria-label="Move navigation">
            <div className="review-navigation-buttons">
              <button
                type="button"
                className="review-navigation-button"
                onClick={moves.onFirst}
                disabled={!game || (!exploration && selectedPly === 0)}
                aria-label="First move"
              >
                |‹
              </button>
              <button
                type="button"
                className="review-navigation-button"
                onClick={moves.onPrevious}
                disabled={!game || (!exploration && selectedPly === 0)}
                aria-label="Previous move"
              >
                ‹
              </button>
              <button
                type="button"
                className="review-navigation-button"
                onClick={moves.onNext}
                disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))}
                aria-label="Next move"
              >
                ›
              </button>
              <button
                type="button"
                className="review-navigation-button"
                onClick={moves.onLast}
                disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))}
                aria-label="Last move"
              >
                ›|
              </button>
            </div>
          </div>
          <nav className="review-tabs" aria-label="Game review sections">
            {([
              ['moves', 'MOVES'],
              ['accuracy', 'GAME REVIEW'],
              ['engine', 'ANALYSIS'],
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
          {(analyzing || loadingSavedAnalysis || analysisProgress.total > 0 || engineError || analysisStorageError) && (
            <section className="review-analysis-status" aria-live="polite">
              {loadingSavedAnalysis && <span className="reviewed-depth">Checking for a saved local review…</span>}
              {analysisProgress.total > 0 && (
                <>
                  <div className="progress-copy">
                    <span>
                      {analyzing
                        ? 'Analyzing positions'
                        : analysisProgress.done === analysisProgress.total && reviewedDepth !== null
                          ? 'Analysis complete'
                          : 'Analysis progress'}
                    </span>
                    <span>{analysisProgress.done}/{analysisProgress.total}</span>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label="Full game review completion"
                    aria-valuemin={0}
                    aria-valuemax={analysisProgress.total}
                    aria-valuenow={analysisProgress.done}
                  >
                    <span style={{ width: `${analysisProgress.total ? (analysisProgress.done / analysisProgress.total) * 100 : 0}%` }} />
                  </div>
                </>
              )}
              {analyzing && <button type="button" className="stop-button" onClick={onStopAnalysis}>Stop analysis</button>}
              {engineError && <p className="error-message" role="alert">{engineError}</p>}
              {analysisStorageError && <p className="error-message" role="alert">{analysisStorageError}</p>}
            </section>
          )}

          <section className="review-tab-content engine-review-tab" hidden={activeReviewTab !== 'engine'}>
            <section className="top-lines-section" aria-label="Top engine lines for this position">
              <div className="list-heading">
                <span className="section-label">TOP ENGINE LINES FOR THIS POSITION</span>
                <label className="engine-depth-control">
                  <span className="muted">{positionAnalyzing ? 'Analyzing…' : 'Depth'}</span>
                  <select
                    value={depth}
                    onChange={(event) => setDepth(Number(event.target.value))}
                    aria-label="Engine search depth"
                  >
                    <option value={10}>10</option>
                    <option value={12}>12</option>
                    <option value={16}>16</option>
                    <option value={20}>20</option>
                  </select>
                </label>
              </div>
              <div className="top-lines">
                {Array.from({ length: showMoreLines ? 6 : 3 }, (_, index) => {
                  const line = visibleEngineLines[index]
                  const engineLineIndex = index
                  const lineRank = index + 1
                  return (
                    <div
                      className={`top-line ${line ? '' : 'top-line-placeholder'}`}
                      key={index}
                    >
                      <span className={`line-rank line-rank-${lineRank}`}>{lineRank}</span>
                      <strong>{line?.san ?? '—'}</strong>
                      <span className="line-score">{line ? formatCandidateScore(line.candidate) : '—'}</span>
                      {line && (
                        <span
                          className={`line-strength line-strength-${lineRank}`}
                          aria-label={`Move confidence ${Math.max(8, Math.min(100, 100 - engineLineIndex * 18))}%`}
                        >
                          <span
                            style={{
                              width: `${Math.max(8, Math.min(100, 100 - engineLineIndex * 18))}%`,
                            }}
                          />
                        </span>
                      )}
                      <span className="line-pv">{line?.pvSan.slice(1, 5).join(' ') ?? ' '}</span>
                      {line ? (
                        <button
                          type="button"
                          className="line-play-button"
                          onClick={() => handleSuggestedMove(line.candidate.move)}
                          disabled={analyzing || positionAnalyzing || Boolean(exploration && boardSide !== currentEvaluation?.sideToMove)}
                          title={`Play ${line.san} on the board`}
                          aria-label={`Play ${line.san} on the board`}
                        >
                          <span aria-hidden="true">▶</span>
                        </button>
                      ) : (
                        <span className="line-play-placeholder" aria-hidden="true" />
                      )}
                      <span className="line-reason">{describeEngineLine(engineLineIndex)}</span>
                    </div>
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
            {game && game.moves.length > 0 && (
              <section className="full-game-review-control" aria-label="Full game review">
                <div className="full-game-review-copy">
                  <span className="section-label">FULL GAME REVIEW</span>
                  <p>Analyze every position to grade both players’ moves.</p>
                  {reviewedDepth !== null && (
                    <span className="reviewed-depth">
                      Last reviewed at depth {reviewedDepth}{savedAnalysisDepth === reviewedDepth ? ' · saved on this device' : ''}
                    </span>
                  )}
                </div>
                <div className="full-game-review-actions">
                  <label className="full-game-review-depth">
                    <span>Review depth</span>
                    <select
                      value={depth}
                      onChange={(event) => setDepth(Number(event.target.value))}
                      disabled={analyzing || positionAnalyzing || loadingSavedAnalysis}
                      aria-label="Full-game review depth"
                    >
                      <option value={10}>10</option>
                      <option value={12}>12</option>
                      <option value={16}>16</option>
                      <option value={20}>20</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="primary-button full-game-review-button"
                    onClick={analyzing ? onStopAnalysis : onAnalyzeFullGame}
                    disabled={loadingSavedAnalysis || positionAnalyzing || (!analyzing && engineStatus !== 'ready')}
                  >
                    {analyzing ? 'Stop analysis' : reviewedDepth !== null ? 'Analyze again' : 'Analyze full game'}
                  </button>
                </div>
              </section>
            )}
            <div className="move-list-section">
              <div className="list-heading">
                <span className="section-label">PLAYED MOVES</span>
                <span className="muted">{game ? `${Math.ceil(game.moves.length / 2)} moves` : 'No game loaded'}</span>
              </div>
              {game ? (
                <>
                  <div className="move-list" ref={moveListRef}>
                    {Array.from({ length: movePairCount }, (_, turnIndex) => {
                      const whiteMoveIndex = turnIndex * 2
                      const whiteVariations = analysisVariations[whiteMoveIndex] ?? []
                      const blackVariations = analysisVariations[whiteMoveIndex + 1] ?? []
                      return (
                        <Fragment key={`turn-${turnIndex + 1}`}>
                          <div className="move-pair">
                            <span className="move-number">{turnIndex + 1}.</span>
                            {[game.moves[whiteMoveIndex], game.moves[whiteMoveIndex + 1]].map((move, moveIndex) => {
                              if (!move) {
                                return <span className="move-pair-empty" key="black-empty" aria-hidden="true" />
                              }

                              const ply = whiteMoveIndex + moveIndex + 1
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
                          {whiteVariations.length > 0 && (
                            <div className="move-variation-section" aria-label={`Analysis branches from move ${turnIndex + 1} White`}>
                              <AnalysisVariationNodes
                                anchorPly={whiteMoveIndex}
                                nodes={whiteVariations}
                                path={[]}
                                onResume={onResumeAnalysisVariation}
                                expandedVariations={expandedVariations}
                                toggleVariation={onToggleAnalysisVariation}
                                activeVariationMoves={exploration?.moves ?? []}
                              />
                            </div>
                          )}
                          {blackVariations.length > 0 && (
                            <div className="move-variation-section" aria-label={`Analysis branches from move ${turnIndex + 1} Black`}>
                              <AnalysisVariationNodes
                                anchorPly={whiteMoveIndex + 1}
                                nodes={blackVariations}
                                path={[]}
                                onResume={onResumeAnalysisVariation}
                                expandedVariations={expandedVariations}
                                toggleVariation={onToggleAnalysisVariation}
                                activeVariationMoves={exploration?.moves ?? []}
                              />
                            </div>
                          )}
                        </Fragment>
                      )
                    })}
                  </div>
                </>
              ) : (
                <p className="empty-lines">Moves from your PGN will appear here.</p>
              )}
            </div>
            <button type="button" className="review-next-button" onClick={() => setActiveReviewTab('accuracy')}>
              Game review <span aria-hidden="true">→</span>
            </button>
          </section>

          <section className="review-tab-content accuracy-review-tab" hidden={activeReviewTab !== 'accuracy'}>
            {game ? (
              <>
                <div className="accuracy-review-content">
                  <div className="game-results accuracy-results">
                    <EvaluationTrend game={game} evaluations={evaluations} moveInsights={moveInsights} />
                    <div className="accuracy-players-row">
                      <span className="accuracy-row-label">Players</span>
                      <div className="accuracy-player-card">
                        <span className="accuracy-player-name">{whitePlayerName}</span>
                        <span className="accuracy-avatar" aria-hidden="true">♙</span>
                      </div>
                      <span aria-hidden="true" />
                      <div className="accuracy-player-card">
                        <span className="accuracy-player-name">{blackPlayerName}</span>
                        <span className="accuracy-avatar" aria-hidden="true">♟</span>
                      </div>
                    </div>
                    <div className="accuracy-score-row">
                      <span className="accuracy-row-label">Accuracy</span>
                      <div className="accuracy-score-cell">
                        <strong>{accuracySummary.white.accuracy === null ? '—' : accuracySummary.white.accuracy.toFixed(1)}</strong>
                        <small>{accuracySummary.white.moves} moves</small>
                      </div>
                      <span aria-hidden="true" />
                      <div className="accuracy-score-cell">
                        <strong>{accuracySummary.black.accuracy === null ? '—' : accuracySummary.black.accuracy.toFixed(1)}</strong>
                        <small>{accuracySummary.black.moves} moves</small>
                      </div>
                    </div>
                    <div className="accuracy-grade-breakdown" aria-label="Move grades by player">
                      {ACCURACY_GRADE_ORDER.map((grade) => {
                        const whiteCount = accuracySummary.white.gradeCounts[grade]
                        const blackCount = accuracySummary.black.gradeCounts[grade]
                        return (
                          <button
                            className="accuracy-grade-row"
                            key={grade}
                            onClick={() => navigateToGrade(grade)}
                            disabled={whiteCount + blackCount === 0}
                          >
                            <span>{grade}</span>
                            <strong style={{ color: GRADE_COLORS[grade] }}>{whiteCount}</strong>
                            <span className="accuracy-grade-icon" style={{ backgroundColor: GRADE_COLORS[grade] }}>
                              {GRADE_SYMBOLS[grade]}
                            </span>
                            <strong style={{ color: GRADE_COLORS[grade] }}>{blackCount}</strong>
                          </button>
                        )
                      })}
                    </div>
                    {!accuracySummary.white.moves && !accuracySummary.black.moves && (
                      <p className="accuracy-note">Analyze the full game to calculate accuracy and move grades.</p>
                    )}
                  </div>
                </div>
                <button type="button" className="review-next-button" onClick={() => setActiveReviewTab('engine')}>
                  Analysis <span aria-hidden="true">→</span>
                </button>
              </>
            ) : (
              <p className="empty-lines">Load a PGN to see accuracy for both players.</p>
            )}
          </section>

        </aside>
  )
}
