import { useMemo } from 'react'
import { Chess, type Move } from 'chess.js'
import {
  describeEvaluationSwing,
  getMoveInsight,
  GRADE_COLORS,
  GRADE_SYMBOLS,
  MOVE_GRADES,
} from '../analysis/scoring'
import { describeStrategicMove, getPositionTactics } from '../analysis/explanations'
import { getPrincipalVariationSan } from '../chess/game'
import type { Evaluation, Exploration, ImportedGame, MoveGrade, MoveInsight } from '../chess/types'

type ReviewModelOptions = {
  boardFen: string
  boardGame: Chess
  currentEvaluation?: Evaluation
  currentMove: Move | null
  game: ImportedGame | null
  selectedPly: number
  exploration: Exploration | null
  liveEvaluations: Record<string, Evaluation>
  explorationEvaluations: Record<string, Evaluation>
  explorationEvaluation: Evaluation | null
  evaluations: Record<number, Evaluation>
  activeMoves: Move[]
  positionAnalyzing: boolean
  showMoreLines: boolean
}

export function useReviewModel({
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
}: ReviewModelOptions) {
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

  const gradeCounts = useMemo(() => {
    const counts = MOVE_GRADES.reduce((result, grade) => {
      result[grade] = 0
      return result
    }, {} as Record<MoveGrade, number>)
    for (const insight of Object.values(moveInsights)) counts[insight.grade] += 1
    return counts
  }, [moveInsights])

  const currentMoveEvaluations = useMemo(() => {
    if (!currentMove) return { before: undefined, after: undefined }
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
    return { before, after }
  }, [currentMove, exploration, liveEvaluations, explorationEvaluations, evaluations, game, selectedPly, explorationEvaluation])

  const currentMoveInsight = useMemo(() => {
    if (!currentMove) return undefined
    const { before, after } = currentMoveEvaluations
    if (before && after) return getMoveInsight(currentMove, activeMoves, activeMoves.length - 1, before, after)
    return !exploration && selectedPly > 0 ? moveInsights[selectedPly] : undefined
  }, [currentMove, currentMoveEvaluations, activeMoves, exploration, selectedPly, moveInsights])

  const boardLabels = currentMove && currentMoveInsight
    ? {
      [currentMove.to]: {
        text: GRADE_SYMBOLS[currentMoveInsight.grade],
        color: '#ffffff',
        background: GRADE_COLORS[currentMoveInsight.grade],
        fontSize: 12,
        corner: 'topRight' as const,
      },
    }
    : undefined

  const engineLines = useMemo(() => (currentEvaluation?.candidates ?? []).slice(0, 6).map((candidate) => {
    const move = boardGame.moves({ verbose: true }).find((legalMove) => legalMove.lan === candidate.move)
    return { candidate, san: move?.san ?? candidate.move, pvSan: getPrincipalVariationSan(boardFen, candidate.pv) }
  }), [boardFen, boardGame, currentEvaluation])
  const topMoves = engineLines.slice(0, 3)
  const visibleEngineLines = showMoreLines ? engineLines : topMoves
  const describeEngineLine = (index: number) => {
    const line = engineLines[index]
    if (!line) return 'Waiting for Stockfish to report this line.'
    const moveReason = describeStrategicMove(boardFen, line.candidate.move)
    if (index === 0) return `Stockfish prefers this move for the current position. ${moveReason}`
    const difference = line.candidate.centipawns !== null && engineLines[0].candidate.centipawns !== null
      ? Math.abs(line.candidate.centipawns - engineLines[0].candidate.centipawns)
      : null
    const comparison = difference === null
      ? ''
      : difference <= 15
        ? 'This stays close to the top choice.'
        : difference <= 60
          ? 'This is a less favorable alternative.'
          : 'The top choice preserves the position much better.'
    return [comparison, moveReason].filter(Boolean).join(' ')
  }
  const opponentReply = currentEvaluation?.candidates[0]
    ? getPrincipalVariationSan(boardFen, currentEvaluation.candidates[0].pv)[0]
    : undefined
  const currentMoveBeforeEvaluation = currentMoveEvaluations.before
  const bestPlayedMoveSan = currentMoveBeforeEvaluation?.bestMove && currentMove
    ? getPrincipalVariationSan(currentMove.before, [currentMoveBeforeEvaluation.bestMove])[0]
    : undefined
  const bestMoveExplanation = !currentMove
    ? 'Select a move to see Stockfish’s preferred choice.'
    : !currentMoveBeforeEvaluation?.bestMove
      ? positionAnalyzing
        ? 'Stockfish is still evaluating the position before this move.'
        : 'Stockfish’s preferred move is not available yet.'
      : currentMoveBeforeEvaluation.bestMove === currentMove.lan
        ? `You played Stockfish’s preferred move (${bestPlayedMoveSan}).`
        : describeStrategicMove(currentMove.before, currentMoveBeforeEvaluation.bestMove)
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
        ? 'This follows a catalogued opening line.'
        : currentMoveBeforeEvaluation?.bestMove === currentMove.lan
          ? 'This was a precise choice for the position.'
          : currentMoveInsight.grade === 'Inaccuracy'
            ? `This is playable, but Stockfish found a more precise continuation.`
            : currentMoveInsight.grade === 'Mistake'
              ? `This misses a stronger continuation and gives up a meaningful part of the position.`
              : currentMoveInsight.grade === 'Blunder'
                ? `This is a major setback; the opponent’s best reply shows the danger.`
                : `Stockfish preferred ${bestPlayedMoveSan ?? 'another move'}; the played move is less accurate.`
  const playedMovePurpose = currentMove
    ? describeStrategicMove(currentMove.before, currentMove.lan)
    : ''
  const playedMoveReply = currentMove && opponentReply
    && opponentReply !== engineLines[0]?.san
    ? `${currentEvaluation?.sideToMove === 'w' ? 'White' : 'Black'}'s strongest reply is ${opponentReply}.`
    : ''
  const currentPositionTactics = currentMove ? getPositionTactics(boardFen) : null
  const currentPositionConsequences = currentPositionTactics
    ? [
      currentPositionTactics.inCheck
        ? `${currentPositionTactics.sideToMove === 'w' ? 'White' : 'Black'} is now in check and must respond.`
        : currentPositionTactics.checks.length
          ? `The side to move has legal checks such as ${currentPositionTactics.checks.join(' and ')}; these are possibilities, not necessarily the best moves.`
          : '',
      currentPositionTactics.weakness
        ? `A simple attack-and-defence count flags ${currentPositionTactics.weakness}; this is a clue, not proof that the piece can be won.`
        : '',
    ].filter(Boolean).join(' ')
    : ''
  const playedMoveExplanation = [
    playedMoveReason,
    currentMove && currentMoveInsight ? playedMovePurpose : '',
    playedMoveImpact ?? '',
    playedMoveReply,
    currentPositionConsequences,
  ].filter(Boolean).join(' ')

  return {
    moveInsights,
    accuracySummary,
    gradeCounts,
    currentMoveInsight,
    boardLabels,
    topMoves,
    visibleEngineLines,
    describeEngineLine,
    playedMoveExplanation,
    bestMoveExplanation,
  }
}
