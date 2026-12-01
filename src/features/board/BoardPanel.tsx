import { ChessiroCanvas, type Arrow, type PromotionPiece, type SquareLabel } from 'chessiro-canvas'
import type { Move, Square } from 'chess.js'
import { formatEvaluation } from '../analysis/scoring'
import { REFERENCE_STYLE_PIECES } from './pieces'
import type {
  BoardOrientation,
  Evaluation,
  Exploration,
  ImportedGame,
  OpeningEntry,
} from '../chess/types'

type BoardPanelProps = {
  boardFen: string
  boardSide: 'w' | 'b'
  boardOrientation: BoardOrientation
  boardLabels?: Record<string, SquareLabel>
  completedOpening: OpeningEntry | null
  currentOpening: OpeningEntry | null
  currentEvaluation?: Evaluation
  currentMove: Move | null
  exploration: Exploration | null
  game: ImportedGame | null
  gameLabel: string
  gameResultLabel: string | null
  legalDests: Map<Square, Square[]>
  openingCatalogLoaded: boolean
  selectedPly: number
  topPlayerName: string
  bottomPlayerName: string
  whiteShare: number
  analysisArrows: Arrow[]
  onBoardMove: (from: string, to: string, promotion?: PromotionPiece) => boolean
  onClearExploration: () => void
  onFlipBoard: () => void
  onFirst: () => void
  onLast: () => void
  onNext: () => void
  onPrevious: () => void
}

export function BoardPanel({
  boardFen,
  boardSide,
  boardOrientation,
  boardLabels,
  completedOpening,
  currentOpening,
  currentEvaluation,
  currentMove,
  exploration,
  game,
  gameLabel,
  gameResultLabel,
  legalDests,
  openingCatalogLoaded,
  selectedPly,
  topPlayerName,
  bottomPlayerName,
  whiteShare,
  analysisArrows,
  onBoardMove,
  onClearExploration,
  onFlipBoard,
  onFirst,
  onLast,
  onNext,
  onPrevious,
}: BoardPanelProps) {
  return (
    <div className="board-panel">
      {completedOpening && (
        <div className="opening-end-banner">
          <span>You played</span>
          <strong>{completedOpening.name}</strong>
        </div>
      )}
      {gameResultLabel && <div className="game-result-banner">{gameResultLabel}</div>}
      <div className="game-heading">
        <div>
          <span className="section-label">GAME</span>
          <h2>{gameLabel}</h2>
        </div>
        <div className="game-heading-actions">
          <button
            type="button"
            className="flip-board-button"
            onClick={onFlipBoard}
            aria-label={boardOrientation === 'white' ? 'Flip board to black perspective' : 'Flip board to white perspective'}
          >
            {boardOrientation === 'white' ? 'Flip board' : 'White at bottom'}
          </button>
          {game?.headers.Result && <span className="result-pill">{game.headers.Result}</span>}
        </div>
      </div>

      <div className="opening-status">
        <span className="section-label">OPENING</span>
        <strong>{currentOpening ? `${currentOpening.name} · ${currentOpening.eco}` : openingCatalogLoaded ? 'Not in the opening catalog yet' : 'Loading opening catalog…'}</strong>
      </div>

      <div className={`board-player ${boardOrientation === 'white' ? 'black-player' : 'white-player'}`}>
        <strong>{topPlayerName}</strong>
      </div>
      <div className="board-with-evaluation">
        <div className="evaluation-column">
          <strong className="evaluation-bar-score">{formatEvaluation(currentEvaluation)}</strong>
          <div
            className="evaluation-bar"
            role="img"
            aria-label={currentEvaluation ? `Evaluation: ${formatEvaluation(currentEvaluation)} from White's perspective` : 'No position evaluation yet'}
            title={currentEvaluation ? `White ${formatEvaluation(currentEvaluation)}` : 'Analyze a position to see its evaluation'}
          >
            {boardOrientation === 'white' ? (
              <>
                <span className="evaluation-black" style={{ height: `${100 - whiteShare}%` }} />
                <span className="evaluation-white" style={{ height: `${whiteShare}%` }} />
              </>
            ) : (
              <>
                <span className="evaluation-white" style={{ height: `${whiteShare}%` }} />
                <span className="evaluation-black" style={{ height: `${100 - whiteShare}%` }} />
              </>
            )}
          </div>
        </div>
        <div className="board-coordinate-wrap">
          <div className="board-frame">
            <ChessiroCanvas
              position={boardFen}
              interactive={Boolean(game)}
              orientation={boardOrientation}
              turnColor={boardSide}
              movableColor={boardSide}
              dests={legalDests}
              onMove={onBoardMove}
              lastMove={currentMove ? { from: currentMove.from, to: currentMove.to } : null}
              arrows={analysisArrows}
              squareLabels={boardLabels}
              onPrevious={onPrevious}
              onNext={onNext}
              onFirst={onFirst}
              onLast={onLast}
              showAnimations={false}
              showMargin={false}
              boardRadius={2}
              theme={{
                id: 'mist-blue',
                name: 'Mist Blue',
                darkSquare: '#7898aa',
                lightSquare: '#dce8ec',
                margin: '#ffffff',
                lastMoveHighlight: '#e5c76b',
                selectedPiece: '#b2c988',
              }}
              notationVisuals={{
                onBoardFontSize: '0px',
                onBoardLeftOffset: '5px',
                onBoardBottomOffset: '4px',
                onLightSquareColor: '#7898aa',
                onDarkSquareColor: '#dce8ec',
                fontWeight: 600,
                opacity: 0.9,
              }}
              pieces={REFERENCE_STYLE_PIECES}
              className="analysis-board"
            />
          </div>
          <div className="board-rank-labels" aria-hidden="true">
            {(boardOrientation === 'white' ? ['8', '7', '6', '5', '4', '3', '2', '1'] : ['1', '2', '3', '4', '5', '6', '7', '8']).map((rank) => (
              <span key={rank}>{rank}</span>
            ))}
          </div>
          <div className="board-file-labels" aria-hidden="true">
            {(boardOrientation === 'white' ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']).map((file) => (
              <span key={file}>{file}</span>
            ))}
          </div>
        </div>
      </div>
      <div className={`board-player ${boardOrientation === 'white' ? 'white-player' : 'black-player'}`}>
        <strong>{bottomPlayerName}</strong>
      </div>

      {exploration && (
        <div className="variation-notice">
          <span>Exploring a {exploration.moves.length}-move variation</span>
          <button type="button" onClick={onClearExploration}>Return to game</button>
        </div>
      )}

      <div className="board-controls">
        <div className="navigation-buttons">
          <button type="button" className="icon-button" onClick={onFirst} disabled={!game || (!exploration && selectedPly === 0)} aria-label="First move">|‹</button>
          <button type="button" className="icon-button" onClick={onPrevious} disabled={!game || (!exploration && selectedPly === 0)} aria-label="Previous move">‹</button>
          <span className="ply-count">
            {exploration
              ? `VAR ${Math.ceil(exploration.moves.length / 2)}`
              : `${Math.ceil(selectedPly / 2)} / ${Math.ceil((game?.moves.length ?? 0) / 2)}`}
          </span>
          <button type="button" className="icon-button" onClick={onNext} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Next move">›</button>
          <button type="button" className="icon-button" onClick={onLast} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Last move">›|</button>
        </div>
        <div className="eval-chip">
          <span className="eval-label">EVAL</span>
          <strong>{formatEvaluation(currentEvaluation)}</strong>
          {currentEvaluation && <span className="eval-depth">d{currentEvaluation.depth}</span>}
        </div>
      </div>
    </div>
  )
}
