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

type OpeningEntry = {
  eco: string
  name: string
  pgn: string
  moves: string[]
  positions: string[]
}

type OpeningGroup = {
  name: string
  eco: string
  variants: OpeningEntry[]
}

type AppView = 'home' | 'free' | 'pgn' | 'openings'
type BoardOrientation = 'white' | 'black'
type AppTheme = 'light' | 'dark'
type ReviewTab = 'engine' | 'moves' | 'accuracy'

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
const OPENING_DATA_FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']
const POPULAR_OPENING_TERMS = [
  'sicilian', 'ruy lopez', 'italian game', 'french defense', 'caro-kann',
  'queen\'s gambit', 'king\'s indian defense', 'nimzo-indian', 'english opening',
  'scandinavian', 'slav defense', 'grünfeld', 'scotch game', 'catalan',
  'pirc defense', 'petrov', 'dutch defense', 'vienna game', 'king\'s gambit',
  'réti opening', 'alekhine', 'modern defense', 'benoni defense',
]
const BLACK_OPENING_PATTERN = /defen[cs]e|sicilian|french|caro.?kann|scandinavian|ale[kx]hine|pirc|modern|slav|gr[uü]nfeld|indian|petrov|philidor|dutch|benoni|owen|countergambit|counterattack|declined|accepted/i
const DEPTH_DESCRIPTIONS: Record<number, string> = {
  10: 'Quick checks. Useful for instant feedback, but tactical details can be missed.',
  12: 'Balanced analysis. A good default for game review and opening study.',
  16: 'Deeper search. More reliable lines, with noticeably more local processing.',
  20: 'Very deep search. Most thorough option, but can take substantially longer per position.',
}

function isBlackOpening(name: string): boolean {
  const familyName = name.split(':')[0]
  if (/opening|king's indian attack/i.test(familyName)) return false
  return BLACK_OPENING_PATTERN.test(familyName)
}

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

function parseOpeningCatalog(files: string[]): OpeningEntry[] {
  return files.flatMap((file) => file.split(/\r?\n/).slice(1).filter(Boolean).map((row) => {
    const [eco, name, pgn] = row.split('\t')
    if (!eco || !name || !pgn) throw new Error('The local opening catalog contains an invalid row.')
    const chess = new Chess()
    chess.loadPgn(pgn)
    const moves = chess.history({ verbose: true })
    return {
      eco,
      name,
      pgn,
      moves: moves.map((move) => move.lan),
      positions: moves.length ? [moves[0].before, ...moves.map((move) => move.after)] : [],
    }
  }))
}

function getOpeningForMoves(moves: Move[], catalog: OpeningEntry[]): OpeningEntry | null {
  if (!moves.length) return null
  const playedPositions = new Map<string, number>()
  playedPositions.set(moves[0].before.split(' ').slice(0, 4).join(' '), 0)
  moves.forEach((move, index) => {
    playedPositions.set(move.after.split(' ').slice(0, 4).join(' '), index + 1)
  })
  let bestMatch: OpeningEntry | null = null
  let bestMatchedPly = -1
  for (const entry of catalog) {
    const finalPosition = entry.positions.at(-1)
    if (!finalPosition) continue
    const matchedPly = playedPositions.get(finalPosition.split(' ').slice(0, 4).join(' '))
    if (matchedPly === undefined) continue
    if (matchedPly > bestMatchedPly || (matchedPly === bestMatchedPly && entry.moves.length > (bestMatch?.moves.length ?? 0))) {
      bestMatch = entry
      bestMatchedPly = matchedPly
    }
  }
  return bestMatch
}

function getPrincipalVariationSan(fen: string, pv: string[]): string[] {
  const chess = new Chess(fen)
  const san: string[] = []
  for (const uci of pv) {
    const move = chess.moves({ verbose: true }).find((candidate) => candidate.lan === uci)
    if (!move) break
    san.push(move.san)
    chess.move(move)
  }
  return san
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

function analyzeFen(
  worker: Worker,
  fen: string,
  depth: number,
  multiPv = 3,
  onUpdate?: (evaluation: Evaluation) => void,
): Promise<Evaluation> {
  const position = new Chess(fen)
  const sideToMove = position.turn()
  if (position.isCheckmate()) {
    return Promise.resolve({
      centipawns: null,
      mate: sideToMove === 'w' ? -1 : 1,
      bestMove: '',
      depth,
      sideToMove,
      candidates: [],
    })
  }
  if (position.isDraw()) {
    return Promise.resolve({
      centipawns: 0,
      mate: null,
      bestMove: '',
      depth,
      sideToMove,
      candidates: [],
    })
  }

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
          const orderedCandidates = [...candidates.values()].sort((a, b) => a.multiPv - b.multiPv)
          const bestCandidate = orderedCandidates[0]
          latest = {
            ...latest,
            ...(bestCandidate && {
              centipawns: bestCandidate.centipawns,
              mate: bestCandidate.mate,
              depth: bestCandidate.depth,
              bestMove: bestCandidate.move,
            }),
            candidates: orderedCandidates,
          }
          onUpdate?.(latest)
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
    worker.postMessage(`setoption name MultiPV value ${multiPv}`)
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

function describeMoveTactic(san: string): string {
  if (san.includes('#')) return 'It delivers checkmate.'
  if (san.includes('+')) return 'It starts with check.'
  if (san.includes('x')) return 'It starts with a capture.'
  if (san === 'O-O' || san === 'O-O-O') return 'It castles to improve king safety.'
  return 'There is no immediate check or capture; the engine prefers the resulting position.'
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
  const [liveEvaluations, setLiveEvaluations] = useState<Record<string, Evaluation>>({})
  const [analyzing, setAnalyzing] = useState(false)
  const [positionAnalyzing, setPositionAnalyzing] = useState(false)
  const [showMoreLines, setShowMoreLines] = useState(false)
  const [reviewedDepth, setReviewedDepth] = useState<number | null>(null)
  const [analysisProgress, setAnalysisProgress] = useState({ done: 0, total: 0 })
  const [exploration, setExploration] = useState<Exploration | null>(null)
  const [explorationEvaluation, setExplorationEvaluation] = useState<Evaluation | null>(null)
  const [explorationEvaluations, setExplorationEvaluations] = useState<Record<string, Evaluation>>({})
  const [activeView, setActiveView] = useState<AppView>('home')
  const [activeReviewTab, setActiveReviewTab] = useState<ReviewTab>('engine')
  const [openingReturnView, setOpeningReturnView] = useState<AppView>('home')
  const [boardOrientation, setBoardOrientation] = useState<BoardOrientation>('white')
  const [theme, setTheme] = useState<AppTheme>('light')
  const [openingCatalog, setOpeningCatalog] = useState<OpeningEntry[]>([])
  const [openingCatalogError, setOpeningCatalogError] = useState('')
  const [openingSearch, setOpeningSearch] = useState('')
  const [openingSide, setOpeningSide] = useState<'all' | 'white' | 'black'>('all')
  const [selectedLibraryOpening, setSelectedLibraryOpening] = useState('')
  const workerRef = useRef<Worker | null>(null)
  const moveListRef = useRef<HTMLDivElement | null>(null)
  const gradeCursorRef = useRef<Partial<Record<MoveGrade, number>>>({})
  const runIdRef = useRef(0)

  useEffect(() => {
    let disposed = false
    void Promise.all(OPENING_DATA_FILES.map(async (file) => {
      const response = await fetch(`/openings/${file}`)
      if (!response.ok) throw new Error(`Could not load the opening catalog file ${file}.`)
      return response.text()
    }))
      .then((files) => {
        if (!disposed) setOpeningCatalog(parseOpeningCatalog(files))
      })
      .catch((cause: unknown) => {
        if (!disposed) setOpeningCatalogError(cause instanceof Error ? cause.message : 'The opening catalog could not be loaded.')
      })

    return () => { disposed = true }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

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
  const currentEvaluation = exploration
    ? liveEvaluations[exploration.fen] ?? explorationEvaluation ?? explorationEvaluations[exploration.fen]
    : liveEvaluations[currentFen] ?? evaluations[selectedPly]
  const activeMoves = useMemo(
    () => exploration
      ? [...(game?.moves.slice(0, exploration.anchorPly) ?? []), ...exploration.moves]
      : game?.moves.slice(0, selectedPly) ?? [],
    [game, selectedPly, exploration],
  )
  const currentOpening = useMemo(() => getOpeningForMoves(activeMoves, openingCatalog), [activeMoves, openingCatalog])
  const completedOpening = useMemo(
    () => activeView === 'pgn' && game && selectedPly >= game.moves.length && !exploration
      ? getOpeningForMoves(game.moves, openingCatalog)
      : null,
    [activeView, game, openingCatalog, selectedPly, exploration],
  )

  useEffect(() => {
    const worker = workerRef.current
    if (!game || !worker || engineStatus !== 'ready' || analyzing) return

    const targets: { fen: string; ply?: number }[] = []
    const addTarget = (fen: string, ply?: number) => {
      const positionPly = ply ?? game.positions.indexOf(fen)
      const cachedEvaluation = exploration
        ? explorationEvaluations[fen] ?? (positionPly >= 0 ? evaluations[positionPly] : undefined)
        : positionPly >= 0 ? evaluations[positionPly] : undefined
      const currentTarget = exploration ? fen === exploration.fen : ply === selectedPly
      const requestedMultiPv = currentTarget && showMoreLines ? 6 : 3
      const position = new Chess(fen)
      if (cachedEvaluation && (
        cachedEvaluation.mate !== null
        || (position.isDraw())
        || (cachedEvaluation.depth >= depth && cachedEvaluation.candidates.length >= requestedMultiPv)
      )) return
      if (!targets.some((target) => target.fen === fen)) targets.push({ fen, ...(positionPly >= 0 && { ply: positionPly }) })
    }

    if (exploration) {
      const previousMove = exploration.moves.at(-1)
      const previousFen = previousMove?.before ?? game.positions[exploration.anchorPly]
      addTarget(previousFen)
      addTarget(exploration.fen)
    } else {
      if (selectedPly > 0) addTarget(game.positions[selectedPly - 1], selectedPly - 1)
      addTarget(game.positions[selectedPly], selectedPly)
    }
    if (!targets.length) return

    let cancelled = false
    let searching = false
    const runId = ++runIdRef.current
    const timer = window.setTimeout(() => {
      void (async () => {
        setPositionAnalyzing(true)
        const mainlineUpdates: Record<number, Evaluation> = {}
        const variationUpdates: Record<string, Evaluation> = {}
        try {
          for (const target of targets) {
            if (cancelled || runId !== runIdRef.current) break
            searching = true
            const currentTarget = exploration ? target.fen === exploration.fen : target.ply === selectedPly
            const multiPv = showMoreLines && currentTarget ? 6 : 3
            const evaluation = await analyzeFen(worker, target.fen, depth, multiPv, (partial) => {
              setLiveEvaluations((current) => ({ ...current, [target.fen]: partial }))
            })
            searching = false
            if (cancelled || runId !== runIdRef.current) break
            if (target.ply !== undefined) mainlineUpdates[target.ply] = evaluation
            if (exploration) variationUpdates[target.fen] = evaluation
          }
        } catch (cause) {
          setEngineError(cause instanceof Error ? cause.message : 'Position analysis failed.')
          setEngineStatus('error')
        } finally {
          if (!cancelled && runId === runIdRef.current) {
            if (Object.keys(mainlineUpdates).length) setEvaluations((current) => ({ ...current, ...mainlineUpdates }))
            if (Object.keys(variationUpdates).length) setExplorationEvaluations((current) => ({ ...current, ...variationUpdates }))
            const currentVariationEvaluation = variationUpdates[exploration?.fen ?? '']
            if (currentVariationEvaluation) setExplorationEvaluation(currentVariationEvaluation)
            setPositionAnalyzing(false)
          }
        }
      })()
    }, 100)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (searching && runId === runIdRef.current) {
        runIdRef.current += 1
        worker.postMessage('stop')
      }
      setPositionAnalyzing(false)
    }
  }, [game, selectedPly, exploration, engineStatus, depth, analyzing, evaluations, explorationEvaluations, showMoreLines])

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
      return {
        accuracy: side.length ? side.reduce((total, { insight }) => total + insight.accuracy, 0) / side.length : null,
        moves: side.length,
      }
    }
    return {
      white: average('w'),
      black: average('b'),
      overall: insights.length ? insights.reduce((sum, { insight }) => sum + insight.accuracy, 0) / insights.length : null,
    }
  }, [game, moveInsights])
  const gradeCounts = useMemo(() => MOVE_GRADES.reduce((counts, grade) => {
    counts[grade] = Object.values(moveInsights).filter((insight) => insight.grade === grade).length
    return counts
  }, {} as Record<MoveGrade, number>), [moveInsights])
  const currentMoveInsight = useMemo(() => {
    if (!currentMove) return undefined
    const before = exploration
      ? liveEvaluations[currentMove.before]
        ?? explorationEvaluations[currentMove.before]
        ?? evaluations[exploration.anchorPly]
      : game && selectedPly > 0
        ? liveEvaluations[game.positions[selectedPly - 1]] ?? evaluations[selectedPly - 1]
        : undefined
    const after = exploration
      ? liveEvaluations[currentMove.after]
        ?? explorationEvaluations[currentMove.after]
        ?? (exploration.fen === currentMove.after ? explorationEvaluation ?? undefined : undefined)
      : game && selectedPly > 0
        ? liveEvaluations[game.positions[selectedPly]] ?? evaluations[selectedPly]
        : undefined
    if (before && after) return getMoveInsight(currentMove, activeMoves, activeMoves.length - 1, before, after)
    return !exploration && selectedPly > 0 ? moveInsights[selectedPly] : undefined
  }, [currentMove, exploration, selectedPly, moveInsights, explorationEvaluations, evaluations, liveEvaluations, explorationEvaluation, activeMoves, game])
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
  const engineLines = useMemo(() => (currentEvaluation?.candidates ?? []).slice(0, 6).map((candidate) => {
    const move = boardGame.moves({ verbose: true }).find((legalMove) => legalMove.lan === candidate.move)
    return { candidate, san: move?.san ?? candidate.move, pvSan: getPrincipalVariationSan(boardFen, candidate.pv) }
  }), [boardFen, boardGame, currentEvaluation])
  const topMoves = engineLines.slice(0, 3)
  const visibleEngineLines = showMoreLines ? engineLines : topMoves
  const describeEngineLine = (index: number) => {
    const line = engineLines[index]
    if (!line) return 'Waiting for Stockfish to report this line.'
    const continuation = line.pvSan.join(' ')
    const moveReason = describeMoveTactic(line.san)
    if (index === 0) {
      return `Stockfish ranks this line first at depth ${line.candidate.depth}. ${moveReason} Expected line: ${continuation}.`
    }
    return `Alternative ${index + 1}, evaluated ${formatCandidateScore(line.candidate)} against ${formatCandidateScore(engineLines[0].candidate)} for line 1. ${moveReason} Expected line: ${continuation}.`
  }
  const bestMoveDisplay = engineLines[0]?.san ?? currentEvaluation?.bestMove ?? '—'
  const bestMoveExplanation = engineLines[0]
    ? describeEngineLine(0)
    : positionAnalyzing
      ? `Stockfish is searching this position at depth ${depth}; candidate moves will appear as results arrive.`
      : 'Select a position or make a move to see Stockfish’s recommendation.'
  const opponentReply = currentEvaluation?.candidates[0]
    ? getPrincipalVariationSan(boardFen, currentEvaluation.candidates[0].pv)[1]
    : undefined
  const opponentReplyExplanation = opponentReply && engineLines[0]
    ? `${opponentReply} follows ${engineLines[0].san} in Stockfish’s top line (${engineLines[0].pvSan.join(' ')}); it is a prediction, not a forced threat.`
    : positionAnalyzing
      ? 'Stockfish is searching for the opponent’s best reply.'
      : 'No predicted reply is available for this position.'
  const currentMoveBeforeEvaluation = currentMove
    ? exploration
      ? liveEvaluations[currentMove.before]
        ?? explorationEvaluations[currentMove.before]
        ?? evaluations[exploration.anchorPly]
      : game && selectedPly > 0
        ? liveEvaluations[game.positions[selectedPly - 1]] ?? evaluations[selectedPly - 1]
        : undefined
    : undefined
  const bestPlayedMoveSan = currentMoveBeforeEvaluation?.bestMove && currentMove
    ? getPrincipalVariationSan(currentMove.before, [currentMoveBeforeEvaluation.bestMove])[0]
    : undefined
  const playedMoveExplanation = !currentMove
    ? 'Select or make a move to see why Stockfish grades it this way.'
    : !currentMoveInsight
      ? positionAnalyzing
        ? 'Stockfish is comparing the position before and after this move.'
        : 'Waiting for both positions to be evaluated.'
      : currentMoveInsight.grade === 'Book'
        ? `Matches a catalogued opening line; the engine estimates ${currentMoveInsight.centipawnLoss} cp loss.`
        : currentMoveBeforeEvaluation?.bestMove === currentMove.lan
          ? `Matches Stockfish’s top move at depth ${currentMoveBeforeEvaluation.depth}, with ${currentMoveInsight.centipawnLoss} cp loss.`
          : `Stockfish preferred ${bestPlayedMoveSan ?? 'another move'}; this move gives up ${currentMoveInsight.centipawnLoss} cp versus that line.`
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
      .filter((player): player is string => Boolean(player && player !== '?'))
      .join(' vs ')
    return players || (game.headers.Event && game.headers.Event !== '?' ? game.headers.Event : 'Imported game')
  }, [game])
  const whitePlayerName = game?.headers.White && game.headers.White !== '?' ? game.headers.White : 'White'
  const blackPlayerName = game?.headers.Black && game.headers.Black !== '?' ? game.headers.Black : 'Black'
  const topPlayerName = boardOrientation === 'white' ? blackPlayerName : whitePlayerName
  const bottomPlayerName = boardOrientation === 'white' ? whitePlayerName : blackPlayerName
  const gameResultLabel = useMemo(() => {
    if (!game || !game.moves.length || selectedPly < game.moves.length || exploration) return null
    const finalPosition = new Chess(game.positions[game.positions.length - 1] ?? new Chess().fen())
    if (activeView === 'free') {
      if (finalPosition.isCheckmate()) return `${finalPosition.turn() === 'w' ? blackPlayerName : whitePlayerName} won by checkmate`
      if (finalPosition.isDraw()) return 'Draw'
      return null
    }
    if (game.headers.Result === '1-0') return `${whitePlayerName} won · 1-0`
    if (game.headers.Result === '0-1') return `${blackPlayerName} won · 0-1`
    if (game.headers.Result === '1/2-1/2') return 'Draw · 1/2-1/2'
    if (finalPosition.isCheckmate()) return `${finalPosition.turn() === 'w' ? blackPlayerName : whitePlayerName} won by checkmate`
    if (finalPosition.isDraw()) return 'Draw'
    return 'Result not recorded in PGN'
  }, [activeView, game, selectedPly, exploration, whitePlayerName, blackPlayerName])
  const openingGroups = useMemo(() => {
    const groups = new Map<string, OpeningGroup>()
    for (const entry of openingCatalog) {
      const group = groups.get(entry.name)
      if (group) group.variants.push(entry)
      else groups.set(entry.name, { name: entry.name, eco: entry.eco, variants: [entry] })
    }

    return [...groups.values()].sort((first, second) => {
      const firstTerm = POPULAR_OPENING_TERMS.findIndex((term) => first.name.toLowerCase().startsWith(term))
      const secondTerm = POPULAR_OPENING_TERMS.findIndex((term) => second.name.toLowerCase().startsWith(term))
      const firstRank = firstTerm < 0 ? Number.MAX_SAFE_INTEGER : firstTerm
      const secondRank = secondTerm < 0 ? Number.MAX_SAFE_INTEGER : secondTerm
      return firstRank - secondRank || first.name.localeCompare(second.name)
    })
  }, [openingCatalog])
  const featuredOpeningGroups = useMemo(() => {
    const featured = POPULAR_OPENING_TERMS.flatMap((term) => {
      const family = openingGroups
        .filter((group) => group.name.toLowerCase().startsWith(term))
        .sort((first, second) => first.name.length - second.name.length)
      return family[0] ? [family[0]] : []
    })
    return [...new Map(featured.map((group) => [group.name, group])).values()]
  }, [openingGroups])
  const openingGroupsToBrowse = openingSearch.trim() ? openingGroups : featuredOpeningGroups
  const visibleOpeningGroups = useMemo(() => openingGroupsToBrowse
    .filter((group) => openingSide === 'all'
      || (openingSide === 'black' ? isBlackOpening(group.name) : !isBlackOpening(group.name)))
    .filter((group) => `${group.name} ${group.eco}`.toLowerCase().includes(openingSearch.trim().toLowerCase()))
    .slice(0, 48), [openingGroupsToBrowse, openingSearch, openingSide])
  const selectedOpeningGroup = openingGroups.find((group) => group.name === selectedLibraryOpening)
  const whiteShare = currentEvaluation
    ? 100 / (1 + Math.exp(-0.004 * Math.max(-1000, Math.min(1000, evaluationAsCentipawns(currentEvaluation)))))
    : 50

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
      setActiveView('pgn')
      setSelectedPly(0)
      setEvaluations({})
      setLiveEvaluations({})
      setReviewedDepth(null)
      setExploration(null)
      setExplorationEvaluation(null)
      setExplorationEvaluations({})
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
    let completed = false

    try {
      for (let index = 0; index < plies.length; index += 1) {
        if (runId !== runIdRef.current) break
        const ply = plies[index]
        const evaluation = await analyzeFen(worker, game.positions[ply], depth)
        if (runId !== runIdRef.current) break

        setEvaluations((current) => ({ ...current, [ply]: evaluation }))
        setAnalysisProgress({ done: index + 1, total: plies.length })
      }
      completed = runId === runIdRef.current && plies.length > 0
    } catch (cause) {
      setEngineError(cause instanceof Error ? cause.message : 'Analysis failed.')
      setEngineStatus('error')
    } finally {
      if (runId === runIdRef.current) {
        setAnalyzing(false)
        if (completed) setReviewedDepth(depth)
      }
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

    const playedMove = nextPosition.move({ from, to, promotion: promotion ?? 'q' })
    if (activeView === 'free' && !exploration) {
      const moves = [...game.moves.slice(0, selectedPly), playedMove]
      const positions = [...game.positions.slice(0, selectedPly + 1), nextPosition.fen()]
      const result = nextPosition.isCheckmate()
        ? nextPosition.turn() === 'w' ? '0-1' : '1-0'
        : nextPosition.isDraw() ? '1/2-1/2' : '*'
      setGame({ ...game, headers: { ...game.headers, Result: result }, moves, positions })
      setSelectedPly(moves.length)
      setEvaluations((current) => Object.fromEntries(Object.entries(current).filter(([ply]) => Number(ply) <= selectedPly)))
      setExplorationEvaluation(null)
      setReviewedDepth(null)
      return true
    }

    setExploration({
      fen: nextPosition.fen(),
      moves: [...(exploration?.moves ?? []), playedMove],
      anchorPly: exploration?.anchorPly ?? selectedPly,
    })
    setExplorationEvaluation(null)
    return true
  }

  function handleSuggestedMove(move: string) {
    if (move.length < 4) return
    const candidate = currentEvaluation?.candidates.find((line) => line.move === move)
    if (!candidate) return
    const originFen = exploration?.fen ?? currentFen
    const afterPosition = new Chess(originFen)
    const suggestedMove = afterPosition.moves({ verbose: true }).find((legalMove) => legalMove.lan === move)
    if (!suggestedMove) return
    afterPosition.move(suggestedMove)
    if (!handleBoardMove(move.slice(0, 2), move.slice(2, 4), move[4] as PromotionPiece | undefined)) return
    const reply = candidate.pv[1]
    const replyCandidate = reply ? { ...candidate, move: reply, pv: candidate.pv.slice(1), multiPv: 1 } : null
    const evaluation: Evaluation = {
      centipawns: candidate.centipawns,
      mate: candidate.mate,
      bestMove: reply ?? '',
      depth: candidate.depth,
      sideToMove: boardSide === 'w' ? 'b' : 'w',
      candidates: replyCandidate ? [replyCandidate] : [],
    }
    const originEvaluation = currentEvaluation
    if (activeView === 'free' && !exploration) {
      setEvaluations((current) => ({ ...current, [selectedPly + 1]: evaluation }))
      return
    }
    setExplorationEvaluations((current) => ({
      ...current,
      ...(originEvaluation && { [originFen]: originEvaluation }),
      [afterPosition.fen()]: evaluation,
    }))
    setExplorationEvaluation(evaluation)
  }

  function navigateToGrade(grade: MoveGrade) {
    const plies = Object.entries(moveInsights)
      .filter(([, insight]) => insight.grade === grade)
      .map(([ply]) => Number(ply))
    if (plies.length === 0) return

    const cursor = gradeCursorRef.current[grade] ?? 0
    const ply = plies[cursor % plies.length]
    gradeCursorRef.current[grade] = cursor + 1
    setActiveReviewTab('moves')
    goToPly(ply)
    requestAnimationFrame(() => moveListRef.current?.querySelector(`[data-ply="${ply}"]`)?.scrollIntoView({ block: 'nearest' }))
  }

  function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    importGame()
  }

  function loadOpeningLine(entry: OpeningEntry) {
    stopAnalysis()
    try {
      const parsed = parsePgn(entry.pgn)
      parsed.headers.Event = entry.name
      setPgn(entry.pgn)
      setGame(parsed)
      setActiveView('pgn')
      setSelectedPly(parsed.moves.length)
      setEvaluations({})
      setLiveEvaluations({})
      setReviewedDepth(null)
      setExploration(null)
      setExplorationEvaluation(null)
      setExplorationEvaluations({})
      setAnalysisProgress({ done: 0, total: 0 })
      setSelectedLibraryOpening(entry.name)
      setActiveView('pgn')
      setOpeningReturnView('pgn')
      setError('')
      requestAnimationFrame(() => document.querySelector('.workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this opening line.')
    }
  }

  function openOpeningLibrary(name?: string) {
    if (name) setSelectedLibraryOpening(name)
    if (activeView !== 'openings') setOpeningReturnView(activeView)
    setActiveView('openings')
    requestAnimationFrame(() => document.getElementById('opening-library')?.scrollIntoView({ behavior: 'smooth' }))
  }

  function closeOpeningLibrary() {
    setActiveView(openingReturnView)
    requestAnimationFrame(() => {
      const selector = openingReturnView === 'home' ? '.home-options' : '.workspace'
      document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function openFreeAnalysis() {
    stopAnalysis()
    const position = new Chess()
    setGame({
      headers: { White: 'You', Black: 'Opponent', Result: '*' },
      moves: [],
      positions: [position.fen()],
    })
    setSelectedPly(0)
    setEvaluations({})
    setLiveEvaluations({})
    setReviewedDepth(null)
    setExploration(null)
    setExplorationEvaluation(null)
    setExplorationEvaluations({})
    setAnalysisProgress({ done: 0, total: 0 })
    setError('')
    setActiveView('free')
    requestAnimationFrame(() => document.querySelector('.workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function openPgnAnalysis() {
    const returningToPgn = activeView === 'pgn' || (activeView === 'openings' && openingReturnView === 'pgn')
    if (!returningToPgn) {
      stopAnalysis()
      setGame(null)
      setSelectedPly(0)
      setEvaluations({})
      setLiveEvaluations({})
      setReviewedDepth(null)
      setExploration(null)
      setExplorationEvaluation(null)
      setExplorationEvaluations({})
      setAnalysisProgress({ done: 0, total: 0 })
      setError('')
    }
    setActiveView('pgn')
  }

  function selectView(view: AppView) {
    if (view === 'free') {
      openFreeAnalysis()
    } else if (view === 'pgn') {
      openPgnAnalysis()
    } else if (view === 'openings') {
      openOpeningLibrary()
    } else {
      stopAnalysis()
      setActiveView('home')
    }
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
      <header className={`topbar ${activeView === 'free' || activeView === 'pgn' ? 'has-mode-heading' : ''}`}>
        <a className="brand" href="#home" aria-label="NIKCHESS home" onClick={(event) => { event.preventDefault(); selectView('home') }}>
          <span className="brand-mark">♞</span>
          <span>NIK<span className="brand-light">CHESS</span></span>
        </a>
        {(activeView === 'free' || activeView === 'pgn') && (
          <div className="active-mode-heading">
            <strong>{activeView === 'free' ? 'Open analysis' : 'Analyze your game with PGN'}</strong>
            <span>
              {activeView === 'free'
                ? 'Play either side and get move-by-move Stockfish feedback.'
                : 'Paste a PGN to review moves and find missed chances.'}
            </span>
          </div>
        )}
        <div className="topbar-actions">
          {activeView !== 'home' && (
            <nav className="mode-nav" aria-label="Analysis modes">
              {activeView !== 'free' && <button type="button" className="mode-nav-button" onClick={() => selectView('free')}>Open analysis</button>}
              {activeView !== 'pgn' && <button type="button" className="mode-nav-button" onClick={() => selectView('pgn')}>Analyze your game</button>}
              {activeView !== 'openings' && <button type="button" className="mode-nav-button" onClick={() => selectView('openings')}>Learn openings</button>}
            </nav>
          )}
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          >
            {theme === 'light' ? '☾' : '☀'}
          </button>
          <div className={`engine-indicator ${engineStatus}`}>
            <span className="status-dot" />
            {engineStatus === 'ready' ? 'Stockfish ready' : engineStatus === 'error' ? 'Engine error' : 'Starting Stockfish'}
          </div>
        </div>
      </header>

      {(activeView === 'home' || activeView === 'openings') && (
        <section className="page-heading">
          <div>
            <h1>{activeView === 'home' ? 'Your chess, your way.' : 'Learn chess openings.'}</h1>
            <p className="subtitle">
              {activeView === 'home'
                ? 'Choose a way to explore, review, or learn with your local chess engine.'
                : 'Browse opening families and load a line to study it with your local Stockfish engine.'}
            </p>
          </div>
        </section>
      )}

      {activeView === 'home' && (
        <section className="home-options" aria-label="Choose an analysis mode">
          <button type="button" className="home-option" onClick={openFreeAnalysis}>
            <span className="home-option-icon" aria-hidden="true">♟</span>
            <span className="section-label">PLAY & ANALYZE</span>
            <strong>Open analysis</strong>
            <span>Make moves for both sides and get instant engine feedback.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="home-option" onClick={() => selectView('pgn')}>
            <span className="home-option-icon" aria-hidden="true">↗</span>
            <span className="section-label">REVIEW A GAME</span>
            <strong>Analyze your game with PGN</strong>
            <span>Paste a game, find inaccuracies, mistakes, and missed chances.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="home-option" onClick={() => selectView('openings')}>
            <span className="home-option-icon" aria-hidden="true">⌕</span>
            <span className="section-label">LEARN & STUDY</span>
            <strong>Learn openings</strong>
            <span>Browse opening lines and explore variations on the board.</span>
            <span className="home-option-arrow" aria-hidden="true">→</span>
          </button>
        </section>
      )}

      <section className="workspace" hidden={activeView !== 'free' && activeView !== 'pgn'}>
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
                onClick={() => setBoardOrientation((current) => current === 'white' ? 'black' : 'white')}
                aria-label={boardOrientation === 'white' ? 'Flip board to black perspective' : 'Flip board to white perspective'}
              >
                {boardOrientation === 'white' ? 'Flip board' : 'White at bottom'}
              </button>
              {game?.headers.Result && <span className="result-pill">{game.headers.Result}</span>}
            </div>
          </div>

          <div className="opening-status">
            <span className="section-label">OPENING</span>
            <strong>{currentOpening ? `${currentOpening.name} · ${currentOpening.eco}` : openingCatalog.length ? 'Not in the opening catalog yet' : 'Loading opening catalog…'}</strong>
          </div>

          <div className={`board-player ${boardOrientation === 'white' ? 'black-player' : 'white-player'}`}>
            <span className="player-color">{boardOrientation === 'white' ? 'BLACK' : 'WHITE'}</span>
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
            <div className="board-frame">
              <ChessiroCanvas
                position={boardFen}
                interactive={Boolean(game)}
                orientation={boardOrientation}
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
                  margin: '#ffffff',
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
          </div>
          <div className={`board-player ${boardOrientation === 'white' ? 'white-player' : 'black-player'}`}>
            <span className="player-color">{boardOrientation === 'white' ? 'WHITE' : 'BLACK'}</span>
            <strong>{bottomPlayerName}</strong>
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
              <span className="ply-count">
                {exploration
                  ? `VAR ${Math.ceil(exploration.moves.length / 2)}`
                  : `${Math.ceil(selectedPly / 2)} / ${Math.ceil((game?.moves.length ?? 0) / 2)}`}
              </span>
              <button type="button" className="icon-button" onClick={handleNext} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Next move">›</button>
              <button type="button" className="icon-button" onClick={goToLast} disabled={!game || (!exploration && selectedPly >= (game?.moves.length ?? 0))} aria-label="Last move">›|</button>
            </div>
            <div className="eval-chip">
              <span className="eval-label">EVAL</span>
              <strong>{formatEvaluation(currentEvaluation)}</strong>
              {currentEvaluation && <span className="eval-depth">d{currentEvaluation.depth}</span>}
            </div>
          </div>

        </div>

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
            <div className="current-analysis">
              <div>
                <span className="section-label">BEST MOVE</span>
                <strong className="best-move">{positionAnalyzing && !engineLines.length ? 'Analyzing position…' : bestMoveDisplay}</strong>
                <span className="analysis-reason">{bestMoveExplanation}</span>
              </div>
              <span className="current-analysis-score">{formatEvaluation(currentEvaluation)}</span>
            </div>

            <section className="top-lines-section" aria-label="Top engine moves">
              <div className="list-heading">
                <span className="section-label">TOP ENGINE LINES</span>
                <span className="muted">{currentEvaluation ? `depth ${currentEvaluation.depth}` : positionAnalyzing ? 'Analyzing…' : 'Waiting for evaluation'}</span>
              </div>
              <div className="top-lines">
                {Array.from({ length: showMoreLines ? 6 : 3 }, (_, index) => {
                  const line = visibleEngineLines[index]
                  return (
                    <button
                      type="button"
                      className={`top-line ${line ? '' : 'top-line-placeholder'}`}
                      key={index}
                      onClick={() => line && handleSuggestedMove(line.candidate.move)}
                      disabled={!line || analyzing || positionAnalyzing || Boolean(exploration && boardSide !== currentEvaluation?.sideToMove)}
                      title={line ? 'Play this engine move on the board' : 'Engine line is being evaluated'}
                    >
                      <span className={`line-rank line-rank-${index + 1}`}>{index + 1}</span>
                      <strong>{line?.san ?? '—'}</strong>
                      <span className="line-score">{line ? formatCandidateScore(line.candidate) : '—'}</span>
                      <span className="line-pv">{line?.pvSan.slice(1, 5).join(' ') ?? ' '}</span>
                      <span className="line-reason">{describeEngineLine(index)}</span>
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
                {showMoreLines ? 'Show top 3 moves' : 'Click here for next best moves'}
              </button>
            </section>

            <div className="opponent-reply">
              <span className="section-label">{currentEvaluation?.sideToMove === 'w' ? 'BLACK' : 'WHITE'} BEST PREDICTED REPLY</span>
              <strong>{opponentReply ?? '—'}</strong>
              <span>{opponentReplyExplanation}</span>
            </div>

            <div className="current-move-quality" aria-live="polite">
              <span className="section-label">PLAYED MOVE QUALITY</span>
              {currentMove ? (
                currentMoveInsight ? (
                  <div className="move-quality-result">
                    <span className={`grade-badge grade-${currentMoveInsight.grade.toLowerCase()}`}>
                      {GRADE_SYMBOLS[currentMoveInsight.grade]} {currentMoveInsight.grade}
                    </span>
                    <span>{currentMove.color === 'w' ? whitePlayerName : blackPlayerName} · {currentMoveInsight.centipawnLoss} cp loss · {currentMoveInsight.accuracy.toFixed(1)}% move accuracy</span>
                  </div>
                ) : (
                  <span className="move-quality-pending">{playedMoveExplanation}</span>
                )
              ) : (
                <span className="move-quality-pending">{playedMoveExplanation}</span>
              )}
              {currentMoveInsight && <span className="analysis-reason">{playedMoveExplanation}</span>}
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
                  <select value={depth} onChange={(event) => setDepth(Number(event.target.value))} disabled={analyzing || positionAnalyzing}>
                    <option value={10}>10 · quick</option>
                    <option value={12}>12 · balanced</option>
                    <option value={16}>16 · deep</option>
                    <option value={20}>20 · very deep</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="primary-button analyze-button"
                  onClick={() => analyzePositions(game ? game.positions.map((_, ply) => ply) : [])}
                  disabled={!game || game.moves.length === 0 || engineStatus !== 'ready' || analyzing || positionAnalyzing}
                >
                  {analyzing ? 'Analyzing…' : reviewedDepth === depth ? 'Reviewed' : reviewedDepth !== null ? `Review at depth ${depth}` : 'Analyze full game'}
                  {!analyzing && reviewedDepth !== depth && <span aria-hidden="true">↗</span>}
                </button>
                {reviewedDepth !== null && <span className="reviewed-depth">Last reviewed at depth {reviewedDepth}</span>}
                {analyzing && (
                  <div className="progress-area" aria-live="polite">
                    <div className="progress-copy"><span>Analyzing positions</span><span>{analysisProgress.done}/{analysisProgress.total}</span></div>
                    <div className="progress-track"><span style={{ width: `${analysisProgress.total ? (analysisProgress.done / analysisProgress.total) * 100 : 0}%` }} /></div>
                    <button type="button" className="stop-button" onClick={stopAnalysis}>Stop analysis</button>
                  </div>
                )}
              </div>
            </div>
            {engineError && <p className="error-message" role="alert">{engineError}</p>}
          </section>
        </aside>
      </section>

      <section className="opening-library" id="opening-library" hidden={activeView !== 'openings'}>
        <div className="opening-library-heading">
          <div>
            <span className="section-label">OPENING LIBRARY</span>
            <h2>Explore popular openings</h2>
            <p>Browse lines for White and Black, then load a variation onto the board as a study game.</p>
          </div>
          <div className="opening-heading-actions">
            <span className="opening-count">{openingCatalog.length ? `${openingGroups.length} openings` : 'Local catalog'}</span>
            <button type="button" className="secondary-button" onClick={closeOpeningLibrary}>Back to analysis</button>
          </div>
        </div>
        <div className="opening-library-controls">
          <input
            type="search"
            value={openingSearch}
            onChange={(event) => setOpeningSearch(event.target.value)}
            placeholder="Search openings or ECO code"
            aria-label="Search openings"
          />
          <div className="opening-side-tabs" aria-label="Filter opening side">
            {([
              ['all', 'All openings'],
              ['white', 'White openings'],
              ['black', 'Black defenses'],
            ] as const).map(([side, label]) => (
              <button
                type="button"
                key={side}
                className={openingSide === side ? 'active' : ''}
                aria-pressed={openingSide === side}
                onClick={() => setOpeningSide(side)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="opening-attribution">
          Source: <a href="https://github.com/lichess-org/chess-openings" target="_blank" rel="noreferrer">Lichess chess-openings</a> · CC0.
          This catalog provides lines and variations, not per-study uploader usernames.
          <a href="/openings/COPYING.txt" target="_blank" rel="noreferrer"> License</a>
        </p>
        {openingCatalogError && <p className="error-message" role="alert">{openingCatalogError}</p>}
        <div className="opening-library-layout">
          <div className="opening-results" aria-label="Opening catalog">
            {visibleOpeningGroups.map((group) => (
              <button
                type="button"
                className={`opening-result ${selectedLibraryOpening === group.name ? 'selected' : ''}`}
                key={group.name}
                onClick={() => setSelectedLibraryOpening(group.name)}
              >
                <span className="opening-eco">{group.eco}</span>
                <span className="opening-result-name">{group.name}</span>
                <span className="opening-variant-count">{group.variants.length}</span>
              </button>
            ))}
            {!openingCatalog.length && !openingCatalogError && <p className="empty-library">Loading local opening data…</p>}
            {openingCatalog.length > 0 && !visibleOpeningGroups.length && <p className="empty-library">No openings match that search.</p>}
            {visibleOpeningGroups.length === 48 && <p className="opening-list-note">Showing 48 matches. Search to narrow the list.</p>}
          </div>
          <div className="opening-study">
            {selectedOpeningGroup ? (
              <>
                <div className="opening-study-heading">
                  <div>
                    <span className="section-label">{selectedOpeningGroup.eco} · OPENING STUDY</span>
                    <h3>{selectedOpeningGroup.name}</h3>
                  </div>
                  <span>{selectedOpeningGroup.variants.length} lines</span>
                </div>
                <div className="opening-variants">
                  {selectedOpeningGroup.variants.map((variant) => (
                    <button type="button" className="opening-variant" key={`${variant.eco}-${variant.pgn}`} onClick={() => loadOpeningLine(variant)}>
                      <span>{variant.pgn}</span>
                      <strong>Study line →</strong>
                    </button>
                  ))}
                </div>
                <p className="opening-study-credit">Catalog credit: Lichess chess-openings contributors. Individual uploader names are not included in this CC0 dataset.</p>
              </>
            ) : (
              <div className="opening-study-empty">
                <span className="section-label">OPENING VARIATIONS</span>
                <p>Select an opening to browse its available lines.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <footer className="footer">
        <span>NIKCHESS</span>
        <span>Stockfish is distributed under GPL-3.0 · See <a href="/engines/LICENSE" target="_blank" rel="noreferrer">license</a></span>
      </footer>
    </main>
  )
}

export default App
