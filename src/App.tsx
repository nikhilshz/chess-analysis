import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Chess, type Move, type Square } from 'chess.js'
import { ChessiroCanvas, resolvePieceImageSrc, type Arrow, type PieceRenderer, type PromotionPiece, type SquareLabel } from 'chessiro-canvas'
import './App.css'

const SAMPLE_PGN = `[Event "Casual Game"]
[White "Player"]
[Black "Opponent"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *`

const REFERENCE_STYLE_PIECES: PieceRenderer = Object.fromEntries(
  (['P', 'N', 'B', 'R', 'Q', 'K'] as const).map((role) => {
    const piece = `b${role}`
    const source = resolvePieceImageSrc(piece)
    const svg = decodeURIComponent(source.slice(source.indexOf(',') + 1))
      .replaceAll('fill:#000000', 'fill:#777777')
      .replaceAll('stroke:#000000', 'stroke:#292d30')
    const imageSource = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`

    return [piece, () => <img src={imageSource} alt={piece} />]
  }),
)

type ImportedGame = {
  headers: Record<string, string | null>
  moves: Move[]
  positions: string[]
}

type Evaluation = {
  centipawns: number | null
  mate: number | null
  bestMove: string
  depth: number
  sideToMove: 'w' | 'b'
  candidates: CandidateMove[]
}

type CandidateMove = {
  move: string
  centipawns: number | null
  mate: number | null
  depth: number
  pv: string[]
  multiPv: number
}

type EngineStatus = 'loading' | 'ready' | 'error'
type MoveGrade = 'Book' | 'Brilliant' | 'Great' | 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder'
type MoveInsight = {
  grade: MoveGrade
  accuracy: number
  centipawnLoss: number
}

type Exploration = {
  fen: string
  moves: Move[]
  anchorPly: number
}

const MOVE_GRADES: MoveGrade[] = ['Book', 'Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder']
const GRADE_SYMBOLS: Record<MoveGrade, string> = {
  Book: 'B',
  Brilliant: '!!',
  Great: '!',
  Best: '✓',
  Excellent: '!',
  Good: '=',
  Inaccuracy: '?!',
  Mistake: '?',
  Blunder: '??',
}
const GRADE_COLORS: Record<MoveGrade, string> = {
  Book: '#607989',
  Brilliant: '#16835d',
  Great: '#43834b',
  Best: '#43834b',
  Excellent: '#668d3c',
  Good: '#858b48',
  Inaccuracy: '#b18b25',
  Mistake: '#c87636',
  Blunder: '#c04e4e',
}
const OPENING_BOOK_LINES = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7',
  'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5',
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6',
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7',
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4',
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6',
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6',
]

type EngineOptions = {
  baseUrl: string
  allowThreads: boolean
  allowRelaxedSimd: boolean
}

declare global {
  interface Window {
    ChessiroSF19?: {
      createWorker: (options: EngineOptions) => Worker
    }
  }
}

function parsePgn(pgn: string): ImportedGame {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const moves = chess.history({ verbose: true })
  const headers = chess.header()
  const positions = moves.length > 0
    ? [moves[0].before, ...moves.map((move) => move.after)]
    : [headers.FEN ?? chess.fen()]

  return { headers, moves, positions }
}

function readCandidate(line: string, sideToMove: 'w' | 'b'): CandidateMove | null {
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/)
  if (!scoreMatch) return null

  const depthMatch = line.match(/\bdepth\s+(\d+)/)
  const multiPvMatch = line.match(/\bmultipv\s+(\d+)/)
  const pvIndex = line.indexOf(' pv ')
  const pv = pvIndex >= 0 ? line.slice(pvIndex + 4).trim().split(/\s+/) : []
  const score = Number(scoreMatch[2])
  const sign = sideToMove === 'w' ? 1 : -1

  return {
    move: pv[0] ?? '',
    centipawns: scoreMatch[1] === 'cp' ? score * sign : null,
    mate: scoreMatch[1] === 'mate' ? score * sign : null,
    depth: depthMatch ? Number(depthMatch[1]) : 0,
    pv,
    multiPv: multiPvMatch ? Number(multiPvMatch[1]) : 1,
  }
}

function analyzeFen(worker: Worker, fen: string, depth: number): Promise<Evaluation> {
  return new Promise((resolve) => {
    let latest: Evaluation = {
      centipawns: null,
      mate: null,
      bestMove: '',
      depth: 0,
      sideToMove: fen.split(' ')[1] === 'b' ? 'b' : 'w',
      candidates: [],
    }
    const candidates = new Map<number, CandidateMove>()

    const handleMessage = (event: MessageEvent<string>) => {
      const line = String(event.data)
      if (line.startsWith('info ')) {
        const candidate = readCandidate(line, latest.sideToMove)
        const current = candidate && candidates.get(candidate.multiPv)
        if (candidate && candidate.move && (!current || candidate.depth >= current.depth)) {
          candidates.set(candidate.multiPv, candidate)
        }
      }

      if (line.startsWith('bestmove ')) {
        const bestMove = line.split(/\s+/)[1] ?? ''
        const orderedCandidates = [...candidates.values()].sort((a, b) => a.multiPv - b.multiPv)
        const bestCandidate = orderedCandidates[0]
        latest = {
          ...latest,
          ...(bestCandidate && {
            centipawns: bestCandidate.centipawns,
            mate: bestCandidate.mate,
            depth: bestCandidate.depth,
          }),
          bestMove,
          candidates: orderedCandidates,
        }
        worker.removeEventListener('message', handleMessage)
        resolve(latest)
      }
    }

    worker.addEventListener('message', handleMessage)
    worker.postMessage(`position fen ${fen}`)
    worker.postMessage(`go depth ${depth}`)
  })
}

function formatEvaluation(evaluation: Evaluation | undefined): string {
  if (!evaluation) return '—'
  if (evaluation.mate !== null) {
    return evaluation.mate > 0 ? `M${evaluation.mate}` : `−M${Math.abs(evaluation.mate)}`
  }
  if (evaluation.centipawns === null) return '—'
  const pawns = evaluation.centipawns / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

function formatCandidateScore(candidate: CandidateMove): string {
  return formatEvaluation({
    centipawns: candidate.centipawns,
    mate: candidate.mate,
    bestMove: candidate.move,
    depth: candidate.depth,
    sideToMove: 'w',
    candidates: [],
  })
}

function evaluationAsCentipawns(evaluation: Evaluation): number {
  if (evaluation.mate !== null) return Math.sign(evaluation.mate) * 10000
  return evaluation.centipawns ?? 0
}

function isBookMove(moves: Move[], moveIndex: number): boolean {
  const playedLine = moves.slice(0, moveIndex + 1).map((move) => move.lan).join(' ')
  return OPENING_BOOK_LINES.some((line) => line.startsWith(playedLine))
}

function getMoveInsight(move: Move, moves: Move[], moveIndex: number, before: Evaluation, after: Evaluation): MoveInsight {
  const sideSign = move.color === 'w' ? 1 : -1
  const beforeForMover = evaluationAsCentipawns(before) * sideSign
  const afterForMover = evaluationAsCentipawns(after) * sideSign
  const centipawnLoss = Math.max(0, beforeForMover - afterForMover)
  const winBefore = 100 / (1 + Math.exp(-0.00368208 * beforeForMover))
  const winAfter = 100 / (1 + Math.exp(-0.00368208 * afterForMover))
  const accuracy = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, winBefore - winAfter)) - 3.1669))
  const bestMovePlayed = before.bestMove === move.lan
  const reply = moves[moveIndex + 1]
  const sacrificedPiece = move.piece !== 'p' && reply?.to === move.to && reply.captured === move.piece

  let grade: MoveGrade
  if (isBookMove(moves, moveIndex)) grade = 'Book'
  else if (sacrificedPiece && bestMovePlayed && centipawnLoss <= 35) grade = 'Brilliant'
  else if (bestMovePlayed && centipawnLoss <= 10) grade = 'Best'
  else if (bestMovePlayed && centipawnLoss <= 25) grade = 'Great'
  else if (centipawnLoss <= 20) grade = 'Excellent'
  else if (centipawnLoss <= 50) grade = 'Good'
  else if (centipawnLoss <= 100) grade = 'Inaccuracy'
  else if (centipawnLoss <= 200) grade = 'Mistake'
  else grade = 'Blunder'

  return { grade, accuracy, centipawnLoss }
}

function App() {
  const [pgn, setPgn] = useState(SAMPLE_PGN)
  const [game, setGame] = useState<ImportedGame | null>(null)
  const [selectedPly, setSelectedPly] = useState(0)
  const [error, setError] = useState('')
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading')
  const [engineError, setEngineError] = useState('')
  const [depth, setDepth] = useState(12)
  const [evaluations, setEvaluations] = useState<Record<number, Evaluation>>({})
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({ done: 0, total: 0 })
  const [exploration, setExploration] = useState<Exploration | null>(null)
  const [explorationEvaluation, setExplorationEvaluation] = useState<Evaluation | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const moveListRef = useRef<HTMLDivElement | null>(null)
  const gradeCursorRef = useRef<Partial<Record<MoveGrade, number>>>({})
  const runIdRef = useRef(0)

  useEffect(() => {
    let worker: Worker | null = null
    let disposed = false

    const startEngine = () => {
      let engine: Worker
      try {
        if (!window.ChessiroSF19) throw new Error('The local Stockfish loader is missing.')
        engine = window.ChessiroSF19.createWorker({
          baseUrl: '/engines/sf19/',
          allowThreads: false,
          allowRelaxedSimd: false,
        })
      } catch (cause) {
        if (!disposed) {
          setEngineError(cause instanceof Error ? cause.message : 'Stockfish could not be initialized.')
          setEngineStatus('error')
        }
        return
      }

      worker = engine
      if (disposed) {
        engine.terminate()
        return
      }

      workerRef.current = engine
      engine.onmessage = (event: MessageEvent<string>) => {
        const line = String(event.data)
        if (line === 'uciok') {
          engine.postMessage('setoption name Hash value 64')
          engine.postMessage('setoption name MultiPV value 3')
          engine.postMessage('isready')
        } else if (line === 'readyok') {
          setEngineStatus('ready')
        }
      }
      engine.onerror = () => {
        setEngineError('Stockfish could not start. Check that the local WASM files are present and reload the page.')
        setEngineStatus('error')
      }
      engine.postMessage('uci')
    }

    queueMicrotask(startEngine)

    return () => {
      disposed = true
      worker?.postMessage('quit')
      worker?.terminate()
      workerRef.current = null
    }
  }, [])

  const currentFen = game?.positions[selectedPly] ?? new Chess().fen()
  const boardFen = exploration?.fen ?? currentFen
  const boardGame = useMemo(() => new Chess(boardFen), [boardFen])
  const boardSide = boardGame.turn()
  const legalDests = useMemo(() => {
    const destinations = new Map<Square, Square[]>()
    for (const move of boardGame.moves({ verbose: true })) {
      const squares = destinations.get(move.from) ?? []
      squares.push(move.to)
      destinations.set(move.from, squares)
    }
    return destinations
  }, [boardGame])
  const currentMove = exploration?.moves.at(-1) ?? (game && selectedPly > 0 ? game.moves[selectedPly - 1] : null)
  const currentEvaluation = exploration ? explorationEvaluation ?? undefined : evaluations[selectedPly]
  const moveInsights = useMemo(() => {
    if (!game) return {}
    return Object.fromEntries(game.moves.flatMap((move, index) => {
      const before = evaluations[index]
      const after = evaluations[index + 1]
      if (!before || !after) return []
      return [[index + 1, getMoveInsight(move, game.moves, index, before, after)]]
    })) as Record<number, MoveInsight>
  }, [game, evaluations])
  const accuracySummary = useMemo(() => {
    const insights = game?.moves.map((move, index) => ({ move, insight: moveInsights[index + 1] }))
      .filter((entry): entry is { move: Move; insight: MoveInsight } => Boolean(entry.insight)) ?? []
    const average = (color: 'w' | 'b') => {
      const side = insights.filter(({ move }) => move.color === color)
      return side.length ? side.reduce((total, { insight }) => total + insight.accuracy, 0) / side.length : null
    }
    return { white: average('w'), black: average('b'), overall: insights.length ? insights.reduce((sum, { insight }) => sum + insight.accuracy, 0) / insights.length : null }
  }, [game, moveInsights])
  const gradeCounts = useMemo(() => MOVE_GRADES.reduce((counts, grade) => {
    counts[grade] = Object.values(moveInsights).filter((insight) => insight.grade === grade).length
    return counts
  }, {} as Record<MoveGrade, number>), [moveInsights])
  const currentMoveInsight = !exploration && selectedPly > 0 ? moveInsights[selectedPly] : undefined
  const currentMoveLabel: SquareLabel | undefined = currentMoveInsight && currentMove
    ? {
      text: GRADE_SYMBOLS[currentMoveInsight.grade],
      color: '#ffffff',
      background: GRADE_COLORS[currentMoveInsight.grade],
      fontSize: 12,
      corner: 'topRight',
    }
    : undefined
  const boardLabels = currentMove && currentMoveLabel ? { [currentMove.to]: currentMoveLabel } : undefined
  const topMoves = useMemo(() => (currentEvaluation?.candidates ?? []).slice(0, 3).map((candidate) => {
    const move = boardGame.moves({ verbose: true }).find((legalMove) => legalMove.lan === candidate.move)
    return { candidate, san: move?.san ?? candidate.move }
  }), [boardGame, currentEvaluation])
  const analysisArrows: Arrow[] = topMoves.flatMap(({ candidate }, index) => {
    const move = candidate.move
    if (move.length < 4) return []
    return [{
      startSquare: move.slice(0, 2),
      endSquare: move.slice(2, 4),
      color: ['#26985f', '#df9b32', '#c75050'][index],
      id: `engine-line-${index + 1}`,
      fadeInMs: 120,
    }]
  })
  const gameLabel = useMemo(() => {
    if (!game) return 'Paste a PGN to get started'
    const players = [game.headers.White, game.headers.Black]
      .filter((player): player is string => Boolean(player))
      .join(' vs ')
    return players || game.headers.Event || 'Imported game'
  }, [game])

  function stopAnalysis() {
    runIdRef.current += 1
    workerRef.current?.postMessage('stop')
    setAnalyzing(false)
  }

  function importGame() {
    stopAnalysis()
    try {
      const parsed = parsePgn(pgn)
      setGame(parsed)
      setSelectedPly(0)
      setEvaluations({})
      setExploration(null)
      setExplorationEvaluation(null)
      setAnalysisProgress({ done: 0, total: 0 })
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not parse this PGN.')
    }
  }

  async function analyzePositions(plies: number[]) {
    const worker = workerRef.current
    if (!worker || engineStatus !== 'ready' || !game) return

    const runId = ++runIdRef.current
    setAnalyzing(true)
    setAnalysisProgress({ done: 0, total: plies.length })

    try {
      for (let index = 0; index < plies.length; index += 1) {
        if (runId !== runIdRef.current) break
        const ply = plies[index]
        const evaluation = await analyzeFen(worker, game.positions[ply], depth)
        if (runId !== runIdRef.current) break

        setEvaluations((current) => ({ ...current, [ply]: evaluation }))
        setAnalysisProgress({ done: index + 1, total: plies.length })
      }
    } catch (cause) {
      setEngineError(cause instanceof Error ? cause.message : 'Analysis failed.')
      setEngineStatus('error')
    } finally {
      if (runId === runIdRef.current) setAnalyzing(false)
    }
  }

  async function analyzeCurrentPosition() {
    if (!exploration) {
      await analyzePositions([selectedPly])
      return
    }

    const worker = workerRef.current
    if (!worker || engineStatus !== 'ready') return

    const runId = ++runIdRef.current
    setAnalyzing(true)
    setAnalysisProgress({ done: 0, total: 1 })
    try {
      const evaluation = await analyzeFen(worker, exploration.fen, depth)
      if (runId === runIdRef.current) {
        setExplorationEvaluation(evaluation)
        setAnalysisProgress({ done: 1, total: 1 })
      }
    } catch (cause) {
      setEngineError(cause instanceof Error ? cause.message : 'Analysis failed.')
      setEngineStatus('error')
    } finally {
      if (runId === runIdRef.current) setAnalyzing(false)
    }
  }

  function handleBoardMove(from: string, to: string, promotion?: PromotionPiece): boolean {
    if (!game) return false
    const origin = exploration?.fen ?? currentFen
    const nextPosition = new Chess(origin)
    const move = nextPosition.moves({ verbose: true }).find((candidate) =>
      candidate.from === from && candidate.to === to && (!promotion || candidate.promotion === promotion),
    )
    if (!move) return false

    nextPosition.move({ from, to, promotion: promotion ?? 'q' })
    setExploration({
      fen: nextPosition.fen(),
      moves: [...(exploration?.moves ?? []), move],
      anchorPly: exploration?.anchorPly ?? selectedPly,
    })
    setExplorationEvaluation(null)
    return true
  }

  function handleSuggestedMove(move: string) {
    if (move.length >= 4) handleBoardMove(move.slice(0, 2), move.slice(2, 4), move[4] as PromotionPiece | undefined)
  }

  function navigateToGrade(grade: MoveGrade) {
    const plies = Object.entries(moveInsights)
      .filter(([, insight]) => insight.grade === grade)
      .map(([ply]) => Number(ply))
    if (plies.length === 0) return

    const cursor = gradeCursorRef.current[grade] ?? 0
    const ply = plies[cursor % plies.length]
    gradeCursorRef.current[grade] = cursor + 1
    goToPly(ply)
    requestAnimationFrame(() => moveListRef.current?.querySelector(`[data-ply="${ply}"]`)?.scrollIntoView({ block: 'nearest' }))
  }

  function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    importGame()
  }

  function handlePrevious() {
    if (exploration) {
      const remainingMoves = exploration.moves.slice(0, -1)
      if (remainingMoves.length === 0) {
        setExploration(null)
      } else {
        setExploration({ ...exploration, fen: remainingMoves.at(-1)!.after, moves: remainingMoves })
      }
      setExplorationEvaluation(null)
      return
    }
    setSelectedPly((ply) => Math.max(0, ply - 1))
  }

  function handleNext() {
    if (exploration) {
      setSelectedPly(Math.min(exploration.anchorPly + 1, game?.moves.length ?? 0))
      setExploration(null)
      setExplorationEvaluation(null)
      return
    }
    setSelectedPly((ply) => Math.min(game ? game.moves.length : 0, ply + 1))
  }

  function goToFirst() {
    setSelectedPly(0)
    setExploration(null)
    setExplorationEvaluation(null)
  }

  function goToLast() {
    setSelectedPly(game?.moves.length ?? 0)
    setExploration(null)
    setExplorationEvaluation(null)
  }

  function goToPly(ply: number) {
    setSelectedPly(ply)
    setExploration(null)
    setExplorationEvaluation(null)
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Local Chess Analysis home">
          <span className="brand-mark">♞</span>
          <span>LOCAL<span className="brand-light">CHESS</span></span>
        </a>
        <div className={`engine-indicator ${engineStatus}`}>
          <span className="status-dot" />
          {engineStatus === 'ready' ? 'Stockfish ready' : engineStatus === 'error' ? 'Engine error' : 'Starting Stockfish'}
        </div>
      </header>

      <section className="page-heading">
        <div>
          <p className="eyebrow">PRIVATE BY DESIGN · RUNS ON THIS DEVICE</p>
          <h1>Review your game.</h1>
          <p className="subtitle">Paste a PGN, replay the moves, and analyze positions with Stockfish running locally in your browser.</p>
        </div>
      </section>

      <section className="workspace">
        <div className="board-panel">
          <div className="game-heading">
            <div>
              <span className="section-label">GAME</span>
              <h2>{gameLabel}</h2>
            </div>
            {game?.headers.Result && <span className="result-pill">{game.headers.Result}</span>}
          </div>

          <div className="board-frame">
            <ChessiroCanvas
              position={boardFen}
              interactive={Boolean(game)}
              turnColor={boardSide}
              movableColor={boardSide}
              dests={legalDests}
              onMove={handleBoardMove}
              lastMove={currentMove ? { from: currentMove.from, to: currentMove.to } : null}
              arrows={analysisArrows}
              squareLabels={boardLabels}
              onPrevious={handlePrevious}
              onNext={handleNext}
              onFirst={goToFirst}
              onLast={goToLast}
              showAnimations={false}
              showMargin={false}
              boardRadius={2}
              theme={{
                id: 'mist-blue',
                name: 'Mist Blue',
                darkSquare: '#7898aa',
                lightSquare: '#dce8ec',
                margin: '#5e432f',
                lastMoveHighlight: '#e5c76b',
                selectedPiece: '#b2c988',
              }}
              notationVisuals={{
                onBoardFontSize: '14px',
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

          {exploration && (
            <div className="variation-notice">
              <span>Exploring a {exploration.moves.length}-move variation</span>
              <button type="button" onClick={() => { setExploration(null); setExplorationEvaluation(null) }}>Return to game</button>
            </div>
          )}

          <div className="board-controls">
            <div className="navigation-buttons">
              <button type="button" className="icon-button" onClick={goToFirst} disabled={!game || (!exploration && selectedPly === 0)} aria-label="First move">|‹</button>
              <button type="button" className="icon-button" onClick={handlePrevious} disabled={!game || (!exploration && selectedPly === 0)} aria-label="Previous move">‹</button>
              <span className="ply-count">{exploration ? `VAR ${exploration.moves.length}` : `${selectedPly} / ${game?.moves.length ?? 0}`}</span>
              <button type="button" className="icon-button" onClick={handleNext} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Next move">›</button>
              <button type="button" className="icon-button" onClick={goToLast} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Last move">›|</button>
            </div>
            <div className="eval-chip">
              <span className="eval-label">EVAL</span>
              <strong>{formatEvaluation(currentEvaluation)}</strong>
              {currentEvaluation && <span className="eval-depth">d{currentEvaluation.depth}</span>}
            </div>
          </div>

          <div className="current-analysis">
            <div>
              <span className="section-label">BEST MOVE</span>
              <strong className="best-move">{currentEvaluation?.bestMove || 'Analyze this position'}</strong>
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={analyzeCurrentPosition}
              disabled={!game || engineStatus !== 'ready' || analyzing}
            >
              Analyze position
            </button>
          </div>

          <section className="top-lines-section" aria-label="Top engine moves">
            <div className="list-heading">
              <span className="section-label">TOP ENGINE MOVES</span>
              <span className="muted">{currentEvaluation ? `depth ${currentEvaluation.depth}` : 'Analyze to show lines'}</span>
            </div>
            {topMoves.length > 0 ? (
              <div className="top-lines">
                {topMoves.map(({ candidate, san }, index) => (
                  <button
                    className="top-line"
                    key={`${candidate.move}-${index}`}
                    onClick={() => handleSuggestedMove(candidate.move)}
                    disabled={analyzing || Boolean(exploration && boardSide !== currentEvaluation?.sideToMove)}
                    title="Play this engine move on the board"
                  >
                    <span className={`line-rank line-rank-${index + 1}`}>{index + 1}</span>
                    <strong>{san}</strong>
                    <span className="line-score">{formatCandidateScore(candidate)}</span>
                    <span className="line-pv">{candidate.pv.slice(1, 5).join(' ')}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-lines">{game ? 'Analyze this position to see Stockfish’s top three lines.' : 'Load a PGN to see engine suggestions.'}</p>
            )}
          </section>

          {game && (
            <div className="move-list-section">
              <div className="list-heading">
                <span className="section-label">MOVES</span>
                <span className="muted">{game.moves.length} plies</span>
              </div>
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
            </div>
          )}
        </div>

        <aside className="side-panel">
          <form className="pgn-card" onSubmit={handleImport}>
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
              onChange={(event) => setPgn(event.target.value)}
              placeholder={'[Event "Game"]\n\n1. e4 e5 2. Nf3 Nc6'}
              spellCheck={false}
              aria-label="PGN notation"
            />
            {error && <p className="error-message" role="alert">{error}</p>}
            <button type="submit" className="primary-button">Load game <span aria-hidden="true">→</span></button>
          </form>

          <section className="analysis-card">
            <div className="card-heading">
              <div>
                <span className="section-label">ENGINE ANALYSIS</span>
                <h2>Stockfish 19</h2>
              </div>
              <span className={`engine-badge ${engineStatus}`}>{engineStatus === 'ready' ? 'LOCAL' : engineStatus === 'error' ? 'ERROR' : 'LOADING'}</span>
            </div>
            <p className="card-description">Stockfish evaluates every position and move locally. Your PGN is not uploaded.</p>

            <label className="depth-control">
              <span>Search depth</span>
              <select value={depth} onChange={(event) => setDepth(Number(event.target.value))} disabled={analyzing}>
                <option value={10}>10 · quick</option>
                <option value={12}>12 · balanced</option>
                <option value={16}>16 · deeper</option>
                <option value={20}>20 · deepest</option>
              </select>
            </label>

            <button
              type="button"
              className="primary-button analyze-button"
              onClick={() => analyzePositions(game ? game.positions.map((_, ply) => ply) : [])}
              disabled={!game || engineStatus !== 'ready' || analyzing}
            >
              {analyzing ? 'Analyzing…' : 'Analyze full game'}
              {!analyzing && <span aria-hidden="true">↗</span>}
            </button>
            {analyzing && (
              <div className="progress-area" aria-live="polite">
                <div className="progress-copy"><span>Analyzing positions</span><span>{analysisProgress.done}/{analysisProgress.total}</span></div>
                <div className="progress-track"><span style={{ width: `${analysisProgress.total ? (analysisProgress.done / analysisProgress.total) * 100 : 0}%` }} /></div>
                <button type="button" className="stop-button" onClick={stopAnalysis}>Stop analysis</button>
              </div>
            )}
            {engineError && <p className="error-message" role="alert">{engineError}</p>}
            {game && (
              <div className="game-results">
                <span className="section-label">GAME ACCURACY</span>
                <div className="accuracy-grid">
                  <div><span>White</span><strong>{accuracySummary.white === null ? '—' : `${accuracySummary.white.toFixed(1)}%`}</strong></div>
                  <div><span>Black</span><strong>{accuracySummary.black === null ? '—' : `${accuracySummary.black.toFixed(1)}%`}</strong></div>
                  <div><span>Overall</span><strong>{accuracySummary.overall === null ? '—' : `${accuracySummary.overall.toFixed(1)}%`}</strong></div>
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
            )}
            <div className="privacy-note"><span aria-hidden="true">●</span> Analysis stays on this device</div>
          </section>

          <section className="how-card">
            <span className="section-label">HOW IT WORKS</span>
            <p>PGN parsing uses chess.js. The board is powered by chessiro-canvas. Stockfish searches positions locally via WebAssembly.</p>
          </section>
        </aside>
      </section>

      <footer className="footer">
        <span>LOCAL CHESS ANALYSIS</span>
        <span>Stockfish is distributed under GPL-3.0 · See <a href="/engines/LICENSE" target="_blank" rel="noreferrer">license</a></span>
      </footer>
    </main>
  )
}

export default App
