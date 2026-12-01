import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Chess, type Move, type Square } from 'chess.js'
import type { Arrow, PromotionPiece, SquareLabel } from 'chessiro-canvas'
import { BoardPanel } from '../features/board/BoardPanel'
import { PgnImportPanel } from '../features/game/PgnImportPanel'
import { AppHeader } from '../components/AppHeader'
import { EngineSettingsPanel } from '../features/engine/EngineSettingsPanel'
import { analyzeFen } from '../features/engine/stockfish'
import {
  describeMoveTactic,
  describePlayedMove,
  describeEvaluationSwing,
  evaluationAsCentipawns,
  formatCandidateScore,
  formatEvaluation,
  getMoveInsight,
  getPositionTactics,
  GRADE_COLORS,
  GRADE_SYMBOLS,
  MOVE_GRADES,
} from '../features/analysis/scoring'
import {
  getAnalysisRecordId,
  getGameAnalysisSignature,
  loadSavedGameAnalysis,
  saveGameAnalysis,
} from '../features/analysis/storage'
import { getPrincipalVariationSan, parsePgn } from '../features/chess/game'
import { HomeLanding } from '../features/home/HomeLanding'
import { OpeningLibrary } from '../features/openings/OpeningLibrary'
import { ReviewPanel } from '../features/review/ReviewPanel'
import {
  getOpeningForMoves,
  isBlackOpening,
  OPENING_DATA_FILES,
  parseOpeningCatalog,
  POPULAR_OPENING_TERMS,
} from '../features/openings/catalog'
import type {
  AppTheme,
  AppView,
  BoardOrientation,
  ChatMessage,
  EngineStatus,
  Evaluation,
  Exploration,
  ImportedGame,
  MoveGrade,
  MoveInsight,
  MoveReference,
  OpeningEntry,
  OpeningGroup,
  ReviewTab,
} from '../features/chess/types'
import '../styles/App.css'

const SAMPLE_PGN = `[Event "Casual Game"]
[White "Player"]
[Black "Opponent"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *`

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
  const [savedAnalysisDepth, setSavedAnalysisDepth] = useState<number | null>(null)
  const [analysisStorageError, setAnalysisStorageError] = useState('')
  const [loadingSavedAnalysis, setLoadingSavedAnalysis] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({ done: 0, total: 0 })
  const [exploration, setExploration] = useState<Exploration | null>(null)
  const [explorationEvaluation, setExplorationEvaluation] = useState<Evaluation | null>(null)
  const [explorationEvaluations, setExplorationEvaluations] = useState<Record<string, Evaluation>>({})
  const [activeView, setActiveView] = useState<AppView>('home')
  const [activeReviewTab, setActiveReviewTab] = useState<ReviewTab>('engine')
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([{
    id: 0,
    role: 'assistant',
    content: 'Ask about a move number, evaluation swing, checks, captures, threats, or weak pieces. I use local Stockfish and game data; no hosted AI service is connected.',
  }])
  const [chatInput, setChatInput] = useState('')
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
  const chatMessagesRef = useRef<HTMLDivElement | null>(null)
  const gradeCursorRef = useRef<Partial<Record<MoveGrade, number>>>({})
  const chatMessageIdRef = useRef(1)
  const analysisLoadIdRef = useRef(0)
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
    if (activeReviewTab === 'chat' && chatMessagesRef.current) {
      chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight
    }
  }, [activeReviewTab, chatMessages])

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

  useEffect(() => {
    const loadId = ++analysisLoadIdRef.current
    if (!game || !game.moves.length || activeView !== 'pgn' || engineStatus !== 'ready') {
      return
    }

    let active = true
    setLoadingSavedAnalysis(true)
    void loadSavedGameAnalysis(getGameAnalysisSignature(game))
      .then((saved) => {
        if (!active) return
        if (!saved) {
          setSavedAnalysisDepth(null)
          setAnalysisStorageError('')
          return
        }

        const complete = saved.depth > 0 && game.positions.every((_, ply) => {
          const evaluation = saved.evaluations[ply]
          return Boolean(evaluation && Number.isFinite(evaluation.depth) && Array.isArray(evaluation.candidates))
        })
        if (!complete) {
          setAnalysisStorageError('The saved review is incomplete. Run Analyze full game to create a fresh report.')
          return
        }

        setEvaluations(saved.evaluations)
        setLiveEvaluations({})
        setReviewedDepth(saved.depth)
        setSavedAnalysisDepth(saved.depth)
        setAnalysisStorageError('')
      })
      .catch((cause: unknown) => {
        if (active) {
          setAnalysisStorageError(cause instanceof Error
            ? `Could not load saved analysis: ${cause.message}`
            : 'Could not load saved analysis from this browser.')
        }
      })
      .finally(() => {
        if (active) setLoadingSavedAnalysis(false)
      })

    return () => {
      active = false
      if (analysisLoadIdRef.current === loadId) {
        analysisLoadIdRef.current += 1
        setLoadingSavedAnalysis(false)
      }
    }
  }, [game, activeView, engineStatus])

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
    if (!game || !worker || engineStatus !== 'ready' || analyzing || loadingSavedAnalysis) return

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
  }, [game, selectedPly, exploration, engineStatus, depth, analyzing, loadingSavedAnalysis, evaluations, explorationEvaluations, showMoreLines])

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
    ? getPrincipalVariationSan(boardFen, currentEvaluation.candidates[0].pv)[0]
    : undefined
  const opponentReplyExplanation = opponentReply && engineLines[0]
    ? `${opponentReply} is Stockfish’s top continuation for the side to move. Expected line: ${engineLines[0].pvSan.join(' ')}.`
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
  const playedMoveImpact = currentMove
    ? describeEvaluationSwing(currentMove.color, currentMoveBeforeEvaluation, currentEvaluation)
    : null
  const playedMoveReason = !currentMove
    ? 'Select or make a move to see why Stockfish grades it this way.'
    : !currentMoveInsight
      ? positionAnalyzing
        ? 'Stockfish is comparing the position before and after this move.'
        : 'Waiting for both positions to be evaluated.'
      : currentMoveInsight.grade === 'Book'
        ? `This follows a catalogued opening line. Stockfish estimates ${currentMoveInsight.centipawnLoss} cp loss for ${currentMove.san}.`
        : currentMoveBeforeEvaluation?.bestMove === currentMove.lan
          ? `${currentMove.san} matches Stockfish’s top choice at depth ${currentMoveBeforeEvaluation.depth}.`
          : `Stockfish preferred ${bestPlayedMoveSan ?? 'another move'} at depth ${currentMoveBeforeEvaluation?.depth ?? depth}; ${currentMove.san} gave up ${currentMoveInsight.centipawnLoss} cp versus that line.`
  const playedMoveReply = currentMove && opponentReply
    ? `${currentEvaluation?.sideToMove === 'w' ? 'White' : 'Black'} can best respond ${opponentReply}${engineLines[0] ? `; expected line: ${engineLines[0].pvSan.join(' ')}` : ''}.`
    : ''
  const playedMoveExplanation = [
    playedMoveReason,
    currentMove && currentMoveInsight ? describePlayedMove(currentMove) : '',
    playedMoveImpact ?? '',
    playedMoveReply,
  ].filter(Boolean).join(' ')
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

  function findMoveReference(question: string): MoveReference | undefined {
    if (!game) return undefined

    const preferSelectedPly = (plies: number[]) =>
      selectedPly > 0 && plies.includes(selectedPly) ? [selectedPly] : plies
    const numberedNotation = question.match(/\b(\d+)\s*(\.\.\.|\.)\s*([a-z0-9+#=]+)/i)
    if (numberedNotation) {
      const moveNumber = Number(numberedNotation[1])
      const color = numberedNotation[2] === '...' ? 'b' : 'w'
      const san = numberedNotation[3].toLowerCase()
      const plies = game.moves.flatMap((move, index) =>
        Math.floor(index / 2) + 1 === moveNumber && move.color === color && move.san.toLowerCase() === san
          ? [index + 1]
          : [],
      )
      return { label: numberedNotation[0], plies }
    }

    const plyNumber = question.match(/\bply\s+#?(\d+)\b/i)
    if (plyNumber) {
      const ply = Number(plyNumber[1])
      return { label: plyNumber[0], plies: ply > 0 && ply <= game.moves.length ? [ply] : [] }
    }

    const fullMoveNumber = question.match(/\b(?:move(?: number)?|at)\s+#?(\d+)\b/i)
    if (fullMoveNumber) {
      const moveNumber = Number(fullMoveNumber[1])
      let plies = game.moves.flatMap((_, index) =>
        Math.floor(index / 2) + 1 === moveNumber ? [index + 1] : [],
      )
      if (/\bwhite\b/i.test(question)) plies = plies.filter((ply) => game.moves[ply - 1].color === 'w')
      if (/\bblack\b/i.test(question)) plies = plies.filter((ply) => game.moves[ply - 1].color === 'b')
      return { label: fullMoveNumber[0], plies: preferSelectedPly(plies) }
    }

    const matchingSan = game.moves.flatMap((move, index) => {
      const escapedSan = move.san.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const pattern = new RegExp(`(^|[^a-z0-9])${escapedSan}(?=$|[^a-z0-9])`, 'i')
      return pattern.test(question) ? [index + 1] : []
    })
    if (matchingSan.length) return { label: 'that move', plies: preferSelectedPly(matchingSan) }

    const square = question.match(/\b([a-h][1-8])\b/i)?.[1]?.toLowerCase()
    if (square) {
      const plies = game.moves.flatMap((move, index) =>
        move.from === square || move.to === square ? [index + 1] : [],
      )
      return { label: square, plies: preferSelectedPly(plies) }
    }

    return undefined
  }

  function explainGameMove(ply: number) {
    if (!game) return 'Load a PGN so I can look up that move.'
    const index = ply - 1
    const move = game.moves[index]
    if (!move) return 'I could not find that move in the loaded game.'

    const beforeFen = game.positions[index]
    const afterFen = game.positions[index + 1]
    const before = liveEvaluations[beforeFen] ?? evaluations[index]
    const after = liveEvaluations[afterFen] ?? evaluations[index + 1]
    const insight = before && after
      ? getMoveInsight(move, game.moves, index, before, after)
      : moveInsights[ply]
    const moveLabel = `${Math.floor(index / 2) + 1}${move.color === 'b' ? '...' : '.'}${move.san}`
    const moveDetail = describePlayedMove(move)
    const bestCandidate = before?.candidates.find((candidate) => candidate.move === before.bestMove)
      ?? before?.candidates[0]
    const bestLine = bestCandidate ? getPrincipalVariationSan(beforeFen, bestCandidate.pv) : []
    const opponentLine = after?.candidates[0]
      ? getPrincipalVariationSan(afterFen, after.candidates[0].pv)
      : []
    const evaluationShift = before && after
      ? ` The evaluation changed from ${formatEvaluation(before)} to ${formatEvaluation(after)} from White’s perspective.`
      : ''
    const grade = insight
      ? ` Stockfish grades it ${insight.grade}, with ${insight.centipawnLoss} cp loss and ${insight.accuracy.toFixed(1)}% move accuracy.`
      : ' Run Analyze full game to compare this move with its neighboring positions.'
    const alternative = bestCandidate && bestLine.length
      ? move.lan === bestCandidate.move
        ? ` Stockfish’s top choice at depth ${bestCandidate.depth} was this move; its line is ${bestLine.join(' ')}.`
        : ` Before the move, Stockfish preferred ${bestLine[0]} at depth ${bestCandidate.depth}; the suggested continuation was ${bestLine.join(' ')}.`
      : ''
    const reply = opponentLine.length
      ? ` After it, the engine’s principal variation continues ${opponentLine.join(' ')}.`
      : ''

    return `${moveLabel}: ${moveDetail}${grade}${evaluationShift}${alternative}${reply}`
  }

  function explainEvaluationSwings() {
    if (!game) return 'Load a PGN and run Analyze full game to review evaluation changes.'
    const swings = game.moves.flatMap((move, index) => {
      const before = liveEvaluations[game.positions[index]] ?? evaluations[index]
      const after = liveEvaluations[game.positions[index + 1]] ?? evaluations[index + 1]
      if (!before || !after) return []
      return [{ move, index, before, after, insight: getMoveInsight(move, game.moves, index, before, after) }]
    }).sort((first, second) => second.insight.centipawnLoss - first.insight.centipawnLoss)

    if (!swings.length) return 'No paired position evaluations are available yet. Run Analyze full game to find where the evaluation shifted.'

    const biggestSwings = swings.slice(0, 3).map(({ move, index, before, after, insight }) => {
      const label = `${Math.floor(index / 2) + 1}${move.color === 'b' ? '...' : '.'}${move.san}`
      return `${label}: ${formatEvaluation(before)} to ${formatEvaluation(after)} from White’s perspective; ${insight.centipawnLoss} cp loss for the mover (${insight.grade}).`
    })
    const coverage = swings.length < game.moves.length
      ? `Only ${swings.length} of ${game.moves.length} moves have paired evaluations; click Analyze full game to review the whole PGN.`
      : 'All mainline moves have paired evaluations.'
    return `Largest evaluated swings: ${biggestSwings.join(' ')} ${coverage} These comparisons use Stockfish evaluations before and after each move; deeper searches can change the estimates.`
  }

  function explainTactics() {
    const tactics = getPositionTactics(boardFen)
    const side = tactics.sideToMove === 'w' ? 'White' : 'Black'
    const playedChecks = game?.moves.flatMap((move, index) =>
      move.san.includes('+') || move.san.includes('#')
        ? [`${Math.floor(index / 2) + 1}${move.color === 'b' ? '...' : '.'}${move.san}`]
        : [],
    ) ?? []
    const playedCaptures = game?.moves.flatMap((move, index) =>
      move.captured
        ? [`${Math.floor(index / 2) + 1}${move.color === 'b' ? '...' : '.'}${move.san}`]
        : [],
    ) ?? []
    const describeList = (label: string, moves: string[]) =>
      `${label}: ${moves.length ? `${moves.slice(0, 8).join(', ')}${moves.length > 8 ? `, and ${moves.length - 8} more` : ''}` : 'none found'}.`
    const checkMoves = tactics.checks.slice(0, 5)
    const captureMoves = tactics.captures.slice(0, 5)
    const weakPieces = tactics.weaknesses.slice(0, 5)
    const pressure = weakPieces.length
      ? `Potentially under-defended pieces: ${weakPieces.join('; ')}. This is a tactical warning, not proof a piece is lost.`
      : 'No non-king piece is currently attacked more times than it is defended by this simple count.'
    const engineLine = engineLines[0]
      ? `Stockfish’s current top line is ${engineLines[0].pvSan.join(' ')}.`
      : 'Stockfish has not produced a current line yet.'

    return `A check attacks the king; a capture removes an opposing piece; a threat creates a forcing problem the opponent must answer. In the loaded game, ${describeList('checks played', playedChecks)} ${describeList('captures played', playedCaptures)} Now ${side} to move has legal checking moves ${checkMoves.length ? checkMoves.join(', ') : 'none'} and legal captures ${captureMoves.length ? captureMoves.join(', ') : 'none'}. Legal moves are not automatically good. ${pressure} ${engineLine}`
  }

  function getLocalChatReply(question: string) {
    const prompt = question.toLowerCase()
    const topLine = engineLines[0]
    const reference = findMoveReference(question)

    if (reference) {
      if (!reference.plies.length) {
        return `I could not find a played move matching “${reference.label}”. Use the exact notation or move number, such as 12...Nf6.`
      }
      if (reference.plies.length > 1) {
        const options = reference.plies.slice(0, 6).map((ply) => {
          const move = game?.moves[ply - 1]
          return move ? `${Math.floor((ply - 1) / 2) + 1}${move.color === 'b' ? '...' : '.'}${move.san}` : ''
        }).filter(Boolean)
        return `I found several moves involving “${reference.label}”: ${options.join(', ')}. Ask about one using its move number, for example ${options[0] ?? '12...Nf6'}.`
      }
      return explainGameMove(reference.plies[0])
    }

    if (/\b(advantage|evaluation|eval|score).*(drop|decreas|change|swing|lost)|\b(why did|where did).*(advantage|eval|score)/.test(prompt)) {
      return explainEvaluationSwings()
    }

    if (/\b(could have happened|what if|what was missed|missed chance)\b/.test(prompt)) {
      return game && selectedPly > 0
        ? explainGameMove(selectedPly)
        : explainEvaluationSwings()
    }

    if (/\b(check|checks|capture|captures|threat|threats|weak\w*|weaking|hanging|tactic|tactics)\b/.test(prompt)) {
      return explainTactics()
    }

    if (prompt.includes('opening')) {
      return currentOpening
        ? `The current line is ${currentOpening.name} (${currentOpening.eco}). The opening label is based on the moves played so far.`
        : 'I do not recognize the current move sequence in the loaded opening catalog.'
    }

    if (prompt.includes('accuracy')) {
      const white = accuracySummary.white
      const black = accuracySummary.black
      if (white.accuracy === null && black.accuracy === null) {
        return 'Player accuracy is not available yet. Run Analyze full game to evaluate the played moves.'
      }
      const whiteResult = white.accuracy === null ? 'not analyzed yet' : `${white.accuracy.toFixed(1)}% across ${white.moves} moves`
      const blackResult = black.accuracy === null ? 'not analyzed yet' : `${black.accuracy.toFixed(1)}% across ${black.moves} moves`
      return `White: ${whiteResult}. Black: ${blackResult}. These scores are based on the moves analyzed so far.`
    }

    if (/\b(played|last move|my move|quality|mistake|blunder|inaccuracy)\b/.test(prompt)) {
      if (currentMove && currentMoveInsight) {
        return `${currentMove.san} is graded ${currentMoveInsight.grade} with ${currentMoveInsight.centipawnLoss} cp loss and ${currentMoveInsight.accuracy.toFixed(1)}% move accuracy. ${playedMoveExplanation}`
      }
      return playedMoveExplanation
    }

    if (/\b(opponent|reply|threat|watch|danger|defend|defense|attack)\b/.test(prompt)) {
      return opponentReply
        ? opponentReplyExplanation
        : positionAnalyzing
          ? 'Stockfish is still searching for the opponent’s best reply.'
          : 'No predicted reply is available for this position yet.'
    }

    if (/\b(why|explain|reason|idea|purpose)\b/.test(prompt)) {
      if (topLine) return `Stockfish's top move is ${topLine.san}. ${describeEngineLine(0)}`
      if (currentMoveInsight) return playedMoveExplanation
      return positionAnalyzing
        ? 'Stockfish is still evaluating this position. Ask again when the candidate lines appear.'
        : 'There is no current engine evaluation to explain yet.'
    }

    if (/\b(evaluation|eval|score|advantage|winning|ahead|better)\b/.test(prompt)) {
      if (!currentEvaluation) {
        return positionAnalyzing
          ? 'Stockfish is still evaluating the current position.'
          : 'There is no evaluation for this position yet. Wait for Stockfish to analyze it.'
      }
      const score = currentEvaluation.centipawns ?? 0
      const summary = currentEvaluation.mate !== null
        ? currentEvaluation.mate > 0 ? 'White has a forced mate.' : 'Black has a forced mate.'
        : score > 30 ? 'White is ahead.' : score < -30 ? 'Black is ahead.' : 'The position is close to balanced.'
      return `${summary} The evaluation is ${formatEvaluation(currentEvaluation)} from White’s perspective at depth ${currentEvaluation.depth}.`
    }

    if (/\b(best|recommend|suggest|should|play|move)\b/.test(prompt)) {
      return topLine
        ? `Stockfish recommends ${topLine.san} at depth ${topLine.candidate.depth}. Evaluation: ${formatCandidateScore(topLine.candidate)}. Line: ${topLine.pvSan.join(' ')}.`
        : positionAnalyzing
          ? 'Stockfish is searching for candidate moves. Try again when the lines appear.'
          : 'There is no current engine line to recommend yet.'
    }

    if (currentEvaluation && topLine) {
      return `Current position: ${formatEvaluation(currentEvaluation)} from White’s perspective. Stockfish’s top line is ${topLine.pvSan.join(' ')}. Ask about the best move, evaluation swings, checks, captures, threats, weaknesses, a played move, opening, or player accuracy.`
    }
    return 'I can analyze the current move, evaluation changes, checks, captures, threats, weaknesses, opening, opponent reply, and player accuracy using local Stockfish and game data.'
  }

  function sendChatMessage(question: string) {
    const content = question.trim()
    if (!content) return

    const userMessage = { id: chatMessageIdRef.current++, role: 'user' as const, content }
    const assistantMessage = {
      id: chatMessageIdRef.current++,
      role: 'assistant' as const,
      content: getLocalChatReply(content),
    }
    setChatMessages((messages) => [...messages, userMessage, assistantMessage])
    setChatInput('')
  }

  function handleChatSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    sendChatMessage(chatInput)
  }

  function clearChat() {
    setChatMessages([{
      id: chatMessageIdRef.current++,
      role: 'assistant',
      content: 'Ask about a move number, evaluation swing, checks, captures, threats, or weak pieces. I use local Stockfish and game data; no hosted AI service is connected.',
    }])
    setChatInput('')
  }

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
      setSavedAnalysisDepth(null)
      setAnalysisStorageError('')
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
    const analysisResults = { ...evaluations }
    setAnalyzing(true)
    setAnalysisProgress({ done: 0, total: plies.length })
    setAnalysisStorageError('')
    let completed = false

    try {
      for (let index = 0; index < plies.length; index += 1) {
        if (runId !== runIdRef.current) break
        const ply = plies[index]
        const evaluation = await analyzeFen(worker, game.positions[ply], depth)
        if (runId !== runIdRef.current) break

        analysisResults[ply] = evaluation
        setEvaluations((current) => ({ ...current, [ply]: evaluation }))
        setAnalysisProgress({ done: index + 1, total: plies.length })
      }
      completed = runId === runIdRef.current && plies.length > 0
      if (completed && plies.length === game.positions.length) {
        const hasEveryPosition = game.positions.every((_, ply) => Boolean(analysisResults[ply]))
        if (!hasEveryPosition) {
          setAnalysisStorageError('The full review finished without every position. It was not saved; please run Analyze full game again.')
        } else {
          try {
            await saveGameAnalysis({
              id: getAnalysisRecordId(getGameAnalysisSignature(game)),
              signature: getGameAnalysisSignature(game),
              depth,
              savedAt: Date.now(),
              evaluations: analysisResults,
            })
            if (runId === runIdRef.current) setSavedAnalysisDepth(depth)
          } catch (cause) {
            if (runId === runIdRef.current) {
              setAnalysisStorageError(cause instanceof Error
                ? `Review completed but could not be saved locally: ${cause.message}`
                : 'Review completed but could not be saved locally.')
            }
          }
        }
      }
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
      setSavedAnalysisDepth(null)
      setAnalysisStorageError('')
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
    setSavedAnalysisDepth(null)
    setAnalysisStorageError('')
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
      setSavedAnalysisDepth(null)
      setAnalysisStorageError('')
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
      <AppHeader
        activeView={activeView}
        engineStatus={engineStatus}
        theme={theme}
        onSelectView={selectView}
        onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
      />
      {(activeView === 'home' || activeView === 'openings') && (
        <HomeLanding
          view={activeView}
          onOpenFreeAnalysis={openFreeAnalysis}
          onOpenPgnAnalysis={() => selectView('pgn')}
          onOpenings={() => selectView('openings')}
        />
      )}

      <section className="workspace" hidden={activeView !== 'free' && activeView !== 'pgn'}>
        <BoardPanel
          boardFen={boardFen}
          boardSide={boardSide}
          boardOrientation={boardOrientation}
          boardLabels={boardLabels}
          completedOpening={completedOpening}
          currentOpening={currentOpening}
          currentEvaluation={currentEvaluation}
          currentMove={currentMove}
          exploration={exploration}
          game={game}
          gameLabel={gameLabel}
          gameResultLabel={gameResultLabel}
          legalDests={legalDests}
          openingCatalogLoaded={openingCatalog.length > 0}
          selectedPly={selectedPly}
          topPlayerName={topPlayerName}
          bottomPlayerName={bottomPlayerName}
          whiteShare={whiteShare}
          analysisArrows={analysisArrows}
          onBoardMove={handleBoardMove}
          onClearExploration={() => { setExploration(null); setExplorationEvaluation(null) }}
          onFlipBoard={() => setBoardOrientation((current) => current === 'white' ? 'black' : 'white')}
          onFirst={goToFirst}
          onLast={goToLast}
          onNext={handleNext}
          onPrevious={handlePrevious}
        />
        <ReviewPanel
          activeReviewTab={activeReviewTab}
          setActiveReviewTab={setActiveReviewTab}
          engine={{
            game,
            engineLines,
            visibleEngineLines,
            positionAnalyzing,
            bestMoveDisplay,
            bestMoveExplanation,
            currentEvaluation,
            showMoreLines,
            setShowMoreLines,
            handleSuggestedMove,
            analyzing,
            exploration,
            boardSide,
            engineStatus,
            describeEngineLine,
            currentMove,
            currentMoveInsight,
            whitePlayerName,
            blackPlayerName,
            playedMoveExplanation,
            gameResultLabel,
            completedOpening,
            openOpeningLibrary,
          }}
          moves={{ game, selectedPly, moveListRef, goToPly, evaluations, moveInsights }}
          accuracy={{ game, whitePlayerName, blackPlayerName, accuracySummary, gradeCounts, navigateToGrade }}
          chat={{ chatMessagesRef, chatMessages, clearChat, sendChatMessage, chatInput, setChatInput, handleChatSubmit }}
        />

        <aside className="side-panel">
          <PgnImportPanel pgn={pgn} error={error} onChange={setPgn} onSubmit={handleImport} />
          <EngineSettingsPanel
            depth={depth}
            engineStatus={engineStatus}
            game={game}
            analyzing={analyzing}
            positionAnalyzing={positionAnalyzing}
            loadingSavedAnalysis={loadingSavedAnalysis}
            reviewedDepth={reviewedDepth}
            savedAnalysisDepth={savedAnalysisDepth}
            analysisProgress={analysisProgress}
            engineError={engineError}
            analysisStorageError={analysisStorageError}
            onDepthChange={setDepth}
            onAnalyzeFullGame={() => analyzePositions(game ? game.positions.map((_, ply) => ply) : [])}
            onStopAnalysis={stopAnalysis}
          />
        </aside>
      </section>

      <OpeningLibrary
        visible={activeView === 'openings'}
        catalogCount={openingCatalog.length}
        openingCount={openingGroups.length}
        openingSearch={openingSearch}
        openingSide={openingSide}
        openingCatalogError={openingCatalogError}
        visibleOpeningGroups={visibleOpeningGroups}
        selectedLibraryOpening={selectedLibraryOpening}
        selectedOpeningGroup={selectedOpeningGroup}
        onSearchChange={setOpeningSearch}
        onSideChange={setOpeningSide}
        onSelectOpening={setSelectedLibraryOpening}
        onLoadLine={loadOpeningLine}
        onClose={closeOpeningLibrary}
      />
      <footer className="footer">
        <span>NIKCHESS</span>
        <span>Stockfish is distributed under GPL-3.0 · See <a href="/engines/LICENSE" target="_blank" rel="noreferrer">license</a></span>
      </footer>
    </main>
  )
}

export default App
