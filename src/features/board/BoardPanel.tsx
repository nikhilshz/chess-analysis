import { useEffect, useRef } from 'react'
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
  onAnalyzeThisPosition: () => void
  onClearExploration: () => void
  onFlipBoard: () => void
  onFirst: () => void
  onLast: () => void
  onNext: () => void
  onPrevious: () => void
}

function getPlayerRating(game: ImportedGame | null, color: 'w' | 'b'): string | null {
  const header = color === 'w' ? 'WhiteElo' : 'BlackElo'
  const rating = game?.headers[header]
  return rating && /^\d+$/.test(rating) ? rating : null
}

function getPlayerFlag(game: ImportedGame | null, color: 'w' | 'b'): string | null {
  const header = color === 'w' ? 'WhiteCountry' : 'BlackCountry'
  const country = game?.headers[header]
  const code = country?.match(/(?:^|\/country\/)([a-z]{2})\/?$/i)?.[1]?.toUpperCase()
  if (!code) return null
  return String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)))
}

function formatClock(value: string | null | undefined): string | null {
  if (!value) return null
  const parts = value.split(':').map(Number)
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) return null

  const totalSeconds = parts.length === 3
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : parts[0] * 60 + parts[1]
  const wholeSeconds = Math.floor(totalSeconds)
  const seconds = String(wholeSeconds % 60).padStart(2, '0')
  if (wholeSeconds >= 3600) {
    const hours = Math.floor(wholeSeconds / 3600)
    const minutes = String(Math.floor((wholeSeconds % 3600) / 60)).padStart(2, '0')
    return `${hours}:${minutes}:${seconds}`
  }
  return `${Math.floor(wholeSeconds / 60)}:${seconds}`
}

function getPlayerClock(
  game: ImportedGame | null,
  color: 'w' | 'b',
  selectedPly: number,
  exploration: Exploration | null,
): string | null {
  const ply = exploration?.anchorPly ?? selectedPly
  const playerColor = color === 'w' ? 'white' : 'black'
  return formatClock(game?.clocks?.[ply]?.[playerColor])
}

function getCapturedPieces(
  game: ImportedGame | null,
  color: 'w' | 'b',
  selectedPly: number,
  exploration: Exploration | null,
): string[] {
  if (!game) return []
  const moves = exploration
    ? [...game.moves.slice(0, exploration.anchorPly), ...exploration.moves]
    : game.moves.slice(0, selectedPly)
  const capturedColor = color === 'w' ? 'b' : 'w'
  const symbols = capturedColor === 'w'
    ? { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕', k: '♔' }
    : { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' }

  return moves.flatMap((move) => (
    move.color === color && move.captured ? [symbols[move.captured]] : []
  ))
}

function BoardPlayer({
  name,
  color,
  rating,
  flag,
  clock,
  capturedPieces,
  position,
  hidden = false,
}: {
  name: string
  color: 'w' | 'b'
  rating: string | null
  flag: string | null
  clock: string | null
  capturedPieces: string[]
  position: 'top' | 'bottom'
  hidden?: boolean
}) {
  return (
    <div
      className={`board-player board-player-${position} ${color === 'w' ? 'white-player' : 'black-player'}${hidden ? ' board-player-hidden' : ''}`}
      aria-hidden={hidden}
    >
      <span className="board-player-avatar" aria-hidden="true">{color === 'w' ? '♙' : '♟'}</span>
      <div className="board-player-details">
        <strong className="board-player-name">
          <span>{name}</span>
          {rating && <span className="board-player-rating">({rating})</span>}
          {flag && <span className="board-player-flag" aria-label="Player country">{flag}</span>}
        </strong>
        {capturedPieces.length > 0 && (
          <span className="board-player-captured" aria-label={`${capturedPieces.length} captured pieces`}>
            {capturedPieces.map((piece, index) => <span key={`${piece}-${index}`}>{piece}</span>)}
          </span>
        )}
      </div>
      {clock && (
        <div className="board-player-clock" aria-label={`${color === 'w' ? 'White' : 'Black'} clock ${clock}`}>
          <span aria-hidden="true">◷</span>
          <strong>{clock}</strong>
        </div>
      )}
    </div>
  )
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
  onAnalyzeThisPosition,
  onClearExploration,
  onFlipBoard,
  onFirst,
  onLast,
  onNext,
  onPrevious,
}: BoardPanelProps) {
  const settingsRef = useRef<HTMLDetailsElement | null>(null)
  const topPlayerColor = boardOrientation === 'white' ? 'b' : 'w'
  const bottomPlayerColor = boardOrientation === 'white' ? 'w' : 'b'
  const openingName = completedOpening
    ? completedOpening.name
    : currentOpening
      ? `${currentOpening.name} · ${currentOpening.eco}`
      : openingCatalogLoaded
        ? 'Not in the opening catalog yet'
        : 'Loading opening catalog…'
  const resultValue = gameResultLabel
    || (game?.headers.Result && game.headers.Result !== '*' ? game.headers.Result : null)

  useEffect(() => {
    function closeSettingsOnOutsideClick(event: PointerEvent) {
      const settings = settingsRef.current
      if (settings?.open && event.target instanceof Node && !settings.contains(event.target)) {
        settings.open = false
      }
    }

    function closeSettingsOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && settingsRef.current?.open) {
        settingsRef.current.open = false
      }
    }

    document.addEventListener('pointerdown', closeSettingsOnOutsideClick)
    document.addEventListener('keydown', closeSettingsOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeSettingsOnOutsideClick)
      document.removeEventListener('keydown', closeSettingsOnEscape)
    }
  }, [])

  const boardSettings = (
    <details className="board-settings" ref={settingsRef}>
      <summary aria-label="Game details and board settings" title="Game details and board settings">⚙</summary>
      <div className="board-settings-popover" role="region" aria-label="Game details and board settings">
        <div className="board-settings-section">
          <span className="section-label">GAME</span>
          <strong>{gameLabel}</strong>
        </div>
        {resultValue && (
          <div className="board-settings-section">
            <span className="section-label">RESULT</span>
            <strong>{resultValue}</strong>
          </div>
        )}
        <div className="board-settings-section">
          <span className="section-label">OPENING</span>
          <strong>{openingName}</strong>
        </div>
        {completedOpening && <p className="board-settings-note">You played {completedOpening.name}.</p>}
        <button
          type="button"
          className="flip-board-button"
          onClick={onFlipBoard}
          aria-label={boardOrientation === 'white' ? 'Flip board to black perspective' : 'Flip board to white perspective'}
        >
          {boardOrientation === 'white' ? 'Flip board' : 'White at bottom'}
        </button>
      </div>
    </details>
  )

  return (
    <div className="board-panel">
      {boardSettings}
      <BoardPlayer
        name={topPlayerName}
        color={topPlayerColor}
        rating={getPlayerRating(game, topPlayerColor)}
        flag={getPlayerFlag(game, topPlayerColor)}
        clock={getPlayerClock(game, topPlayerColor, selectedPly, exploration)}
        capturedPieces={getCapturedPieces(game, topPlayerColor, selectedPly, exploration)}
        position="top"
        hidden={Boolean(exploration)}
      />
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
                onBoardFontSize: '12px',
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
      {exploration && (
        <div className="variation-actions" role="group" aria-label="Exploration actions">
          <button type="button" className="variation-return-button" onClick={onClearExploration}>
            Return To Real game
          </button>
          <button type="button" className="variation-analyze-button" onClick={onAnalyzeThisPosition}>
            Analyze this position
          </button>
        </div>
      )}
      {!exploration && (
        <BoardPlayer
          name={bottomPlayerName}
          color={bottomPlayerColor}
          rating={getPlayerRating(game, bottomPlayerColor)}
          flag={getPlayerFlag(game, bottomPlayerColor)}
          clock={getPlayerClock(game, bottomPlayerColor, selectedPly, exploration)}
          capturedPieces={getCapturedPieces(game, bottomPlayerColor, selectedPly, exploration)}
          position="bottom"
        />
      )}

    </div>
  )
}
