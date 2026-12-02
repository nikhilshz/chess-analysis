import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Chess, type Move, type Square } from 'chess.js'
import type { Arrow, PromotionPiece } from 'chessiro-canvas'
import { BoardPanel } from '../features/board/BoardPanel'
import { PgnImportPanel } from '../features/game/PgnImportPanel'
import { AppHeader } from '../components/AppHeader'
import { AccountSyncDialog } from '../features/account/AccountSyncDialog'
import { useReviewSync } from '../features/account/useReviewSync'
import { analyzeFen } from '../features/engine/stockfish'
import { useStockfishEngine } from '../features/engine/useStockfishEngine'
import {
  evaluationAsCentipawns,
} from '../features/analysis/scoring'
import {
  getAnalysisRecordId,
  getGameAnalysisSignature,
  loadSavedGameAnalysis,
  saveGameAnalysis,
} from '../features/analysis/storage'
import { addAnalysisVariationPath, parsePgn } from '../features/chess/game'
import { HomeLanding } from '../features/home/HomeLanding'
import { OpeningLibrary } from '../features/openings/OpeningLibrary'
import { useOpeningCatalog } from '../features/openings/useOpeningCatalog'
import { ReviewPanel } from '../features/review/ReviewPanel'
import { useReviewModel } from '../features/review/useReviewModel'
import { getOpeningForMoves } from '../features/openings/catalog'
import type {
  AppTheme,
  AppView,
  AnalysisVariationNode,
  BoardOrientation,
  Evaluation,
  Exploration,
  ImportedGame,
  MoveGrade,
  OpeningEntry,
  ReviewTab,
  SavedGameAnalysis,
} from '../features/chess/types'
import '../styles/App.css'

const SAMPLE_PGN = `[Event "Casual Game"]
[White "Player"]
[Black "Opponent"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *`

function getVariationExpansionKeys(
  anchorPly: number,
  moves: Move[],
  roots: AnalysisVariationNode[],
): Record<string, boolean> {
  const expanded: Record<string, boolean> = {}
  let nodes = roots
  const path: Move[] = []

  for (const move of moves) {
    const node = nodes.find((candidate) => candidate.move.lan === move.lan)
    if (!node) break
    path.push(node.move)
    expanded[`${anchorPly}:${path.map((item) => item.lan).join('.')}`] = true
    nodes = node.children
  }

  if (moves.length && !Object.keys(expanded).length) {
    expanded[`${anchorPly}:${moves[0].lan}`] = true
  }

  return expanded
}

function App() {
  const [pgn, setPgn] = useState(SAMPLE_PGN)
  const [game, setGame] = useState<ImportedGame | null>(null)
  const [selectedPly, setSelectedPly] = useState(0)
  const [error, setError] = useState('')
  const [depth, setDepth] = useState(10)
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
  const [automaticAnalysisPending, setAutomaticAnalysisPending] = useState(false)
  const autoAnalyzeOnLoadRef = useRef(false)
  const [exploration, setExploration] = useState<Exploration | null>(null)
  const [analysisVariations, setAnalysisVariations] = useState<Record<number, AnalysisVariationNode[]>>({})
  const [expandedAnalysisVariations, setExpandedAnalysisVariations] = useState<Record<string, boolean>>({})
  const [explorationEvaluation, setExplorationEvaluation] = useState<Evaluation | null>(null)
  const [explorationEvaluations, setExplorationEvaluations] = useState<Record<string, Evaluation>>({})
  const [activeView, setActiveView] = useState<AppView>('home')
  const [activeReviewTab, setActiveReviewTab] = useState<ReviewTab>('moves')
  const [gameReviewActive, setGameReviewActive] = useState(false)
  const [openedChessComGames, setOpenedChessComGames] = useState<Set<string>>(() => new Set())
  const [openingReturnView, setOpeningReturnView] = useState<AppView>('home')
  const [boardOrientation, setBoardOrientation] = useState<BoardOrientation>('white')
  const [theme, setTheme] = useState<AppTheme>('dark')
  const [openingStudyActive, setOpeningStudyActive] = useState(false)
  const {
    catalog: openingCatalog,
    catalogError: openingCatalogError,
    search: openingSearch,
    setSearch: setOpeningSearch,
    side: openingSide,
    setSide: setOpeningSide,
    selectedOpening: selectedLibraryOpening,
    setSelectedOpening: setSelectedLibraryOpening,
    groups: openingGroups,
    visibleGroups: visibleOpeningGroups,
    selectedGroup: selectedOpeningGroup,
  } = useOpeningCatalog()
  const {
    status: engineStatus,
    error: engineError,
    workerRef,
    reportError: reportEngineError,
  } = useStockfishEngine()
  const reviewSync = useReviewSync()
  const moveListRef = useRef<HTMLDivElement | null>(null)
  const gradeCursorRef = useRef<Partial<Record<MoveGrade, number>>>({})
  const analyzePositionsRef = useRef<((plies: number[]) => Promise<void>) | null>(null)
  const analysisLoadIdRef = useRef(0)
  const runIdRef = useRef(0)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const handlePopState = () => {
      runIdRef.current += 1
      workerRef.current?.postMessage('stop')
      setAnalyzing(false)
      setGameReviewActive(false)
      setOpeningStudyActive(false)
      setActiveView('home')
      setExploration(null)
      setAnalysisVariations({})
      setExpandedAnalysisVariations({})
      setExplorationEvaluation(null)
    }
    window.addEventListener('popstate', handlePopState)
    window.history.replaceState({ nikchessView: 'home' }, '', window.location.href)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [workerRef])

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
    () => activeView === 'pgn' && !openingStudyActive && game && selectedPly >= game.moves.length && !exploration
      ? getOpeningForMoves(game.moves, openingCatalog)
      : null,
    [activeView, game, openingStudyActive, openingCatalog, selectedPly, exploration],
  )

  useEffect(() => {
    const worker = workerRef.current
    if (!game || !worker || engineStatus !== 'ready' || analyzing || loadingSavedAnalysis) return

    const targets: { fen: string; ply?: number }[] = []
    const getRequestedMultiPv = (fen: string, currentTarget: boolean) => {
      const desired = currentTarget && showMoreLines ? 6 : 3
      return Math.min(desired, Math.max(1, new Chess(fen).moves().length))
    }
    const addTarget = (fen: string, ply?: number) => {
      const positionPly = ply ?? game.positions.indexOf(fen)
      const cachedEvaluation = exploration
        ? explorationEvaluations[fen] ?? (positionPly >= 0 ? evaluations[positionPly] : undefined)
        : positionPly >= 0 ? evaluations[positionPly] : undefined
      const currentTarget = exploration ? fen === exploration.fen : ply === selectedPly
      const requestedMultiPv = getRequestedMultiPv(fen, currentTarget)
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
            const multiPv = getRequestedMultiPv(target.fen, currentTarget)
            const evaluation = await analyzeFen(worker, target.fen, depth, multiPv, (partial) => {
              setLiveEvaluations((current) => ({ ...current, [target.fen]: partial }))
            })
            searching = false
            if (cancelled || runId !== runIdRef.current) break
            if (target.ply !== undefined) mainlineUpdates[target.ply] = evaluation
            if (exploration) variationUpdates[target.fen] = evaluation
          }
        } catch (cause) {
          reportEngineError(cause, 'Position analysis failed.')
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
  }, [game, selectedPly, exploration, engineStatus, depth, analyzing, loadingSavedAnalysis, evaluations, explorationEvaluations, showMoreLines, reportEngineError, workerRef])

  const whitePlayerName = game?.headers.White && game.headers.White !== '?' ? game.headers.White : 'White'
  const blackPlayerName = game?.headers.Black && game.headers.Black !== '?' ? game.headers.Black : 'Black'
  const {
    moveInsights,
    accuracySummary,
    currentMoveInsight,
    boardLabels,
    topMoves,
    visibleEngineLines,
    describeEngineLine,
    playedMoveExplanation,
    bestMoveExplanation,
  } = useReviewModel({
    boardFen,
    boardGame,
    currentEvaluation,
    currentMove,
    game,
    selectedPly,
    exploration,
    liveEvaluations,
    explorationEvaluations,
    explorationEvaluation,
    evaluations,
    activeMoves,
    positionAnalyzing,
    showMoreLines,
  })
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
  const topPlayerName = boardOrientation === 'white' ? blackPlayerName : whitePlayerName
  const bottomPlayerName = boardOrientation === 'white' ? whitePlayerName : blackPlayerName
  const gameResultLabel = useMemo(() => {
    if (!game || openingStudyActive || !game.moves.length || selectedPly < game.moves.length || exploration) return null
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
  }, [activeView, game, openingStudyActive, selectedPly, exploration, whitePlayerName, blackPlayerName])
  const whiteShare = currentEvaluation
    ? 100 / (1 + Math.exp(-0.004 * Math.max(-1000, Math.min(1000, evaluationAsCentipawns(currentEvaluation)))))
    : 50
  const analysisProgressPercent = analysisProgress.total
    ? Math.round((analysisProgress.done / analysisProgress.total) * 100)
    : 0
  const showFullGameAnalysisOverlay = analyzing
    || (automaticAnalysisPending && reviewedDepth === null && engineStatus !== 'error')

  function stopAnalysis() {
    runIdRef.current += 1
    workerRef.current?.postMessage('stop')
    autoAnalyzeOnLoadRef.current = false
    setAutomaticAnalysisPending(false)
    setAnalyzing(false)
  }

  function pushView(view: AppView) {
    window.history.pushState({ nikchessView: view }, '', window.location.href)
  }

  function resetAnalysisState() {
    analysisLoadIdRef.current += 1
    setEvaluations({})
    setLiveEvaluations({})
    setReviewedDepth(null)
    setSavedAnalysisDepth(null)
    setAnalysisStorageError('')
    setLoadingSavedAnalysis(false)
    autoAnalyzeOnLoadRef.current = false
    setAutomaticAnalysisPending(false)
    setExploration(null)
    setExpandedAnalysisVariations({})
    setExplorationEvaluation(null)
    setExplorationEvaluations({})
    setAnalysisProgress({ done: 0, total: 0 })
  }

  const restoreSavedAnalysis = useCallback((importedGame: ImportedGame) => {
    const loadId = ++analysisLoadIdRef.current
    if (!importedGame.moves.length) {
      setLoadingSavedAnalysis(false)
      return
    }

    setLoadingSavedAnalysis(true)
    void loadSavedGameAnalysis(getGameAnalysisSignature(importedGame))
      .then((saved) => {
        if (loadId !== analysisLoadIdRef.current) return
        if (!saved) {
          setSavedAnalysisDepth(null)
          setAnalysisStorageError('')
          return
        }

        const complete = saved.depth > 0 && importedGame.positions.every((_, ply) => {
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
        setAnalysisProgress({
          done: importedGame.positions.length,
          total: importedGame.positions.length,
        })
        autoAnalyzeOnLoadRef.current = false
        setAutomaticAnalysisPending(false)
        setAnalysisStorageError('')
      })
      .catch((cause: unknown) => {
        if (loadId === analysisLoadIdRef.current) {
          setAnalysisStorageError(cause instanceof Error
            ? `Could not load saved analysis: ${cause.message}`
            : 'Could not load saved analysis from this browser.')
        }
      })
      .finally(() => {
        if (loadId === analysisLoadIdRef.current) setLoadingSavedAnalysis(false)
      })
  }, [])

  function importGame(pgnText = pgn, gameUrl?: string) {
    stopAnalysis()
    try {
      const parsed = parsePgn(pgnText)
      setPgn(pgnText)
      setGame(parsed)
      setActiveView('pgn')
      setGameReviewActive(true)
      setActiveReviewTab('moves')
      if (gameUrl) {
        setOpenedChessComGames((opened) => new Set(opened).add(gameUrl))
      }
      setOpeningStudyActive(false)
      setSelectedPly(0)
      resetAnalysisState()
      if (parsed.moves.length) {
        autoAnalyzeOnLoadRef.current = true
        setAutomaticAnalysisPending(true)
        setAnalysisProgress({ done: 0, total: parsed.positions.length })
      }
      restoreSavedAnalysis(parsed)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not parse this PGN.')
    }
  }

  async function analyzePositions(plies: number[]) {
    const worker = workerRef.current
    if (!worker || engineStatus !== 'ready' || !game) return

    autoAnalyzeOnLoadRef.current = false
    setAutomaticAnalysisPending(false)
    const runId = ++runIdRef.current
    const analysisResults = { ...evaluations }
    setAnalyzing(true)
    setAnalysisProgress({ done: 0, total: plies.length })
    setAnalysisStorageError('')
    let completed = false
    let completedReviewDepth = depth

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
          const savedReview: SavedGameAnalysis = {
            id: getAnalysisRecordId(getGameAnalysisSignature(game)),
            signature: getGameAnalysisSignature(game),
            depth,
            savedAt: Date.now(),
            evaluations: analysisResults,
          }
          let savedLocally = false
          try {
            await saveGameAnalysis(savedReview)
            savedLocally = true
            if (runId === runIdRef.current) setSavedAnalysisDepth(depth)
          } catch (cause) {
            if (runId === runIdRef.current) {
              setAnalysisStorageError(cause instanceof Error
                ? `Review completed but could not be saved locally: ${cause.message}`
                : 'Review completed but could not be saved locally.')
            }
          }
          if (savedLocally && runId === runIdRef.current) {
            try {
              const bestSavedReview = await reviewSync.saveReview(savedReview)
              if (bestSavedReview && runId === runIdRef.current) {
                completedReviewDepth = bestSavedReview.depth
                if (bestSavedReview.savedAt !== savedReview.savedAt || bestSavedReview.depth !== savedReview.depth) {
                  setEvaluations(bestSavedReview.evaluations)
                  setSavedAnalysisDepth(bestSavedReview.depth)
                }
              }
            } catch (cause) {
              if (runId === runIdRef.current) {
                setAnalysisStorageError(cause instanceof Error
                  ? `Review is saved in this browser, but cloud sync failed: ${cause.message}`
                  : 'Review is saved in this browser, but cloud sync failed.')
              }
            }
          }
        }
      }
    } catch (cause) {
      reportEngineError(cause, 'Analysis failed.')
    } finally {
      if (runId === runIdRef.current) {
        setAnalyzing(false)
        if (completed) setReviewedDepth(completedReviewDepth)
      }
    }
  }

  analyzePositionsRef.current = analyzePositions

  useEffect(() => {
    if (!autoAnalyzeOnLoadRef.current || !game || !game.moves.length || loadingSavedAnalysis || analyzing) return
    if (reviewedDepth !== null) {
      autoAnalyzeOnLoadRef.current = false
      return
    }
    if (engineStatus === 'loading') return
    if (engineStatus === 'error') {
      autoAnalyzeOnLoadRef.current = false
      return
    }

    autoAnalyzeOnLoadRef.current = false
    void analyzePositionsRef.current?.(game.positions.map((_, ply) => ply))
  }, [game, loadingSavedAnalysis, analyzing, reviewedDepth, engineStatus])

  function handleBoardMove(from: string, to: string, promotion?: PromotionPiece): boolean {
    if (!game) return false
    const origin = exploration?.fen ?? currentFen
    const nextPosition = new Chess(origin)
    const move = nextPosition.moves({ verbose: true }).find((candidate) =>
      candidate.from === from && candidate.to === to && (!promotion || candidate.promotion === promotion),
    )
    if (!move) return false

    const playedMove = nextPosition.move(move)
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

    if (!exploration && game.moves[selectedPly]?.lan === playedMove.lan) {
      setSelectedPly(selectedPly + 1)
      return true
    }

    const anchorPly = exploration?.anchorPly ?? selectedPly
    const moves = [...(exploration?.moves ?? []), playedMove]
    setExploration({
      fen: nextPosition.fen(),
      moves,
      anchorPly,
    })
    setAnalysisVariations((current) => ({
      ...current,
      [anchorPly]: addAnalysisVariationPath(current[anchorPly] ?? [], moves),
    }))
    setExpandedAnalysisVariations((current) => ({
      ...current,
      ...getVariationExpansionKeys(anchorPly, moves, analysisVariations[anchorPly] ?? []),
    }))
    setExplorationEvaluation(null)
    return true
  }

  function resumeAnalysisVariation(anchorPly: number, moves: ImportedGame['moves']) {
    if (!game) return
    const fen = moves.at(-1)?.after ?? game.positions[anchorPly]
    if (!fen) return

    setSelectedPly(anchorPly)
    setExploration({ anchorPly, moves, fen })
    setExpandedAnalysisVariations((current) => ({
      ...current,
      ...getVariationExpansionKeys(anchorPly, moves, analysisVariations[anchorPly] ?? []),
    }))
    setExplorationEvaluation(explorationEvaluations[fen] ?? null)
  }

  function toggleAnalysisVariation(key: string) {
    setExpandedAnalysisVariations((current) => ({ ...current, [key]: !current[key] }))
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
      setSelectedPly(parsed.moves.length)
      resetAnalysisState()
      restoreSavedAnalysis(parsed)
      setSelectedLibraryOpening(entry.name)
      setActiveView('pgn')
      setActiveReviewTab('engine')
      setGameReviewActive(false)
      setOpeningStudyActive(true)
      pushView('pgn')
      setOpeningReturnView('pgn')
      setError('')
      requestAnimationFrame(() => document.querySelector('.workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this opening line.')
    }
  }

  function openOpeningLibrary(name?: string) {
    setOpeningStudyActive(false)
    if (name) setSelectedLibraryOpening(name)
    if (activeView !== 'openings') setOpeningReturnView(activeView)
    setActiveView('openings')
    pushView('openings')
    requestAnimationFrame(() => document.getElementById('opening-library')?.scrollIntoView({ behavior: 'smooth' }))
  }

  function closeOpeningLibrary() {
    setOpeningStudyActive(false)
    setActiveView(openingReturnView)
    pushView(openingReturnView)
    requestAnimationFrame(() => {
      const selector = openingReturnView === 'home' ? '.home-options' : '.workspace'
      document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function openFreeAnalysis() {
    stopAnalysis()
    setGameReviewActive(false)
    setOpeningStudyActive(false)
    const position = new Chess()
    setGame({
      headers: { White: 'You', Black: 'Opponent', Result: '*' },
      moves: [],
      positions: [position.fen()],
    })
    setActiveReviewTab('engine')
    setSelectedPly(0)
    resetAnalysisState()
    setError('')
    setActiveView('free')
    pushView('free')
    requestAnimationFrame(() => document.querySelector('.workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function openPgnAnalysis() {
    if (activeView === 'pgn') {
      if (gameReviewActive || openingStudyActive) {
        stopAnalysis()
        setGameReviewActive(false)
        setOpeningStudyActive(false)
        pushView('pgn')
      }
      return
    }

    setOpeningStudyActive(false)
    setGameReviewActive(false)
    stopAnalysis()
    setGame(null)
    setSelectedPly(0)
    resetAnalysisState()
    setError('')
    setActiveView('pgn')
    pushView('pgn')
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
      setGameReviewActive(false)
      setOpeningStudyActive(false)
      setActiveView('home')
      pushView('home')
    }
  }

  function handlePrevious() {
    if (exploration) {
      const remainingMoves = exploration.moves.slice(0, -1)
      if (remainingMoves.length === 0) {
        setSelectedPly(exploration.anchorPly)
        setExploration(null)
        setExpandedAnalysisVariations({})
      } else {
        setExploration({ ...exploration, fen: remainingMoves.at(-1)!.after, moves: remainingMoves })
        setExpandedAnalysisVariations((current) => ({
          ...current,
          ...getVariationExpansionKeys(
            exploration.anchorPly,
            remainingMoves,
            analysisVariations[exploration.anchorPly] ?? [],
          ),
        }))
      }
      setExplorationEvaluation(null)
      return
    }
    setSelectedPly((ply) => Math.max(0, ply - 1))
  }

  function handleNext() {
    if (exploration) {
      let nextNodes = analysisVariations[exploration.anchorPly] ?? []
      for (const move of exploration.moves) {
        const node = nextNodes.find((candidate) => candidate.move.lan === move.lan)
        if (!node) {
          nextNodes = []
          break
        }
        nextNodes = node.children
      }

      const nextMove = nextNodes[0]?.move
      if (nextMove) {
        const moves = [...exploration.moves, nextMove]
        setExploration({ ...exploration, fen: nextMove.after, moves })
        setExpandedAnalysisVariations((current) => ({
          ...current,
          ...getVariationExpansionKeys(
            exploration.anchorPly,
            moves,
            analysisVariations[exploration.anchorPly] ?? [],
          ),
        }))
        setExplorationEvaluation(explorationEvaluations[nextMove.after] ?? null)
        return
      }

      setSelectedPly(Math.min(exploration.anchorPly + exploration.moves.length, game?.moves.length ?? 0))
      setExploration(null)
      setExpandedAnalysisVariations({})
      setExplorationEvaluation(null)
      return
    }
    setSelectedPly((ply) => Math.min(game ? game.moves.length : 0, ply + 1))
  }

  function goToFirst() {
    setSelectedPly(0)
    setExploration(null)
    setExpandedAnalysisVariations({})
    setExplorationEvaluation(null)
  }

  function goToLast() {
    setSelectedPly(game?.moves.length ?? 0)
    setExploration(null)
    setExpandedAnalysisVariations({})
    setExplorationEvaluation(null)
  }

  function goToPly(ply: number) {
    setSelectedPly(ply)
    setExploration(null)
    setExpandedAnalysisVariations({})
    setExplorationEvaluation(null)
  }

  return (
    <>
    <main className="app-shell" inert={showFullGameAnalysisOverlay}>
      <AppHeader
        activeView={activeView}
        engineStatus={engineStatus}
        theme={theme}
        accountLabel={reviewSync.authLoading ? 'Loading…' : reviewSync.user
          ? reviewSync.syncEnabled
            ? reviewSync.syncStatus === 'error' ? 'Sync error' : reviewSync.syncStatus === 'syncing' ? 'Syncing…' : 'Sync on'
            : 'Enable sync'
          : reviewSync.configured ? 'Sign in' : 'Cloud sync'}
        accountDisabled={reviewSync.authLoading}
        onSelectView={selectView}
        onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
        onOpenAccount={reviewSync.openDialog}
      />
      {reviewSync.dialogOpen && (
        <AccountSyncDialog
          configured={reviewSync.configured}
          user={reviewSync.user}
          syncEnabled={reviewSync.syncEnabled}
          syncStatus={reviewSync.syncStatus}
          localReviewCount={reviewSync.localReviewCount}
          error={reviewSync.error}
          onClose={reviewSync.closeDialog}
          onSignIn={() => { void reviewSync.signInWithGitHub() }}
          onEnableSync={() => {
            void reviewSync.enableSync().then(() => {
              if (game) restoreSavedAnalysis(game)
            })
          }}
          onSkipSync={reviewSync.skipSync}
          onSyncNow={() => {
            void reviewSync.syncNow()
              .then(() => {
                if (game) restoreSavedAnalysis(game)
              })
              .catch(() => undefined)
          }}
          onSignOut={() => { void reviewSync.signOut() }}
        />
      )}
      {(activeView === 'home' || activeView === 'openings') && (
        <HomeLanding
          view={activeView}
          onOpenFreeAnalysis={openFreeAnalysis}
          onOpenPgnAnalysis={() => selectView('pgn')}
          onOpenings={() => selectView('openings')}
        />
      )}

      {activeView === 'pgn' && (
        <PgnImportPanel
          hidden={gameReviewActive || openingStudyActive}
          pgn={pgn}
          error={error}
          openedChessComGames={openedChessComGames}
          onChange={setPgn}
          onSubmit={handleImport}
          onLoadChessComGame={(pgnText, url) => importGame(pgnText, url)}
        />
      )}

      {(activeView === 'free' || (activeView === 'pgn' && (gameReviewActive || openingStudyActive))) && (
      <section className={`workspace ${activeView === 'free' || openingStudyActive || gameReviewActive ? 'workspace-review-only' : ''}`}>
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
          onAnalyzeThisPosition={() => setActiveReviewTab('engine')}
          onClearExploration={() => {
            setExploration(null)
            setExpandedAnalysisVariations({})
            setExplorationEvaluation(null)
          }}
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
            depth,
            setDepth,
            visibleEngineLines,
            positionAnalyzing,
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
            bestMoveExplanation,
            gameResultLabel,
            completedOpening,
            openOpeningLibrary,
            analysisProgress,
            loadingSavedAnalysis,
            reviewedDepth,
            savedAnalysisDepth,
            analysisStorageError,
            engineError,
            onAnalyzeFullGame: () => analyzePositions(game ? game.positions.map((_, ply) => ply) : []),
            onStopAnalysis: stopAnalysis,
          }}
          moves={{
            game,
            selectedPly,
            moveListRef,
            goToPly,
            onFirst: goToFirst,
            onLast: goToLast,
            onNext: handleNext,
            onPrevious: handlePrevious,
            evaluations,
            moveInsights,
            analysisVariations,
            onResumeAnalysisVariation: resumeAnalysisVariation,
            expandedVariations: expandedAnalysisVariations,
            onToggleAnalysisVariation: toggleAnalysisVariation,
          }}
          accuracy={{ game, whitePlayerName, blackPlayerName, accuracySummary, navigateToGrade }}
        />

      </section>
      )}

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
    </main>
    {showFullGameAnalysisOverlay && (
      <div
        className="full-game-analysis-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="full-game-analysis-title"
        aria-describedby="full-game-analysis-description"
      >
        <section className="full-game-analysis-card">
          <span className="full-game-analysis-spinner" aria-hidden="true" />
          <p className="full-game-analysis-kicker">FULL GAME REVIEW</p>
          <h1 id="full-game-analysis-title">ANALYZING</h1>
          <p className="full-game-analysis-depth">Depth {depth}</p>
          <p id="full-game-analysis-description" className="full-game-analysis-description">
            Reviewing positions in your game
          </p>
          <div className="full-game-analysis-progress-copy">
            <span>Positions analyzed</span>
            <span>{analysisProgress.done}/{analysisProgress.total}</span>
          </div>
          <div
            className="full-game-analysis-progress"
            role="progressbar"
            aria-label="Full game analysis progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={analysisProgressPercent}
          >
            <span style={{ width: `${analysisProgressPercent}%` }} />
          </div>
          <button type="button" className="stop-button" onClick={stopAnalysis} autoFocus>
            Stop analysis
          </button>
        </section>
      </div>
    )}
    </>
  )
}

export default App
