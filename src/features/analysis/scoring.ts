import { Chess, type Move } from 'chess.js'
import type { CandidateMove, Evaluation, MoveGrade, MoveInsight } from '../chess/types'

export const MOVE_GRADES: MoveGrade[] = ['Book', 'Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder']

export const GRADE_SYMBOLS: Record<MoveGrade, string> = {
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

export const GRADE_COLORS: Record<MoveGrade, string> = {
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

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

export function formatEvaluation(evaluation: Evaluation | undefined): string {
  if (!evaluation) return '—'
  if (evaluation.mate !== null) {
    return evaluation.mate > 0 ? `M${evaluation.mate}` : `−M${Math.abs(evaluation.mate)}`
  }
  if (evaluation.centipawns === null) return '—'
  const pawns = evaluation.centipawns / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

export function formatEvaluationForSide(evaluation: Evaluation, color: 'w' | 'b'): string {
  const sign = color === 'w' ? 1 : -1
  if (evaluation.mate !== null) {
    const mate = evaluation.mate * sign
    return mate > 0 ? `M${mate}` : `−M${Math.abs(mate)}`
  }
  if (evaluation.centipawns === null) return '—'
  const pawns = (evaluation.centipawns * sign) / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

export function describeEvaluationSwing(
  color: 'w' | 'b',
  before: Evaluation | undefined,
  after: Evaluation | undefined,
): string | null {
  if (!before || !after) return null
  const player = color === 'w' ? 'White' : 'Black'
  const beforeScore = formatEvaluationForSide(before, color)
  const afterScore = formatEvaluationForSide(after, color)
  if (before.mate !== null || after.mate !== null || before.centipawns === null || after.centipawns === null) {
    return `${player}'s evaluation changed from ${beforeScore} to ${afterScore}.`
  }

  const swing = ((after.centipawns - before.centipawns) * (color === 'w' ? 1 : -1)) / 100
  const signedSwing = `${swing > 0 ? '+' : swing < 0 ? '−' : ''}${Math.abs(swing).toFixed(2)}`
  const direction = swing > 0 ? 'improved' : swing < 0 ? 'fell' : 'stayed level'
  return `${player}'s evaluation ${direction}: ${beforeScore} → ${afterScore} (${signedSwing} pawns for ${player}).`
}

export function formatCandidateScore(candidate: CandidateMove): string {
  return formatEvaluation({
    centipawns: candidate.centipawns,
    mate: candidate.mate,
    bestMove: candidate.move,
    depth: candidate.depth,
    sideToMove: 'w',
    candidates: [],
  })
}

export function describeMoveTactic(san: string): string {
  if (san.includes('#')) return 'It delivers checkmate.'
  if (san.includes('+')) return 'It starts with check.'
  if (san.includes('x')) return 'It starts with a capture.'
  if (san === 'O-O' || san === 'O-O-O') return 'It castles to improve king safety.'
  return 'There is no immediate check or capture; the engine prefers the resulting position.'
}

export function describePlayedMove(move: Move): string {
  const details: string[] = []
  if (move.san.includes('#')) details.push('It gives checkmate.')
  else if (move.san.includes('+')) details.push('It gives check.')
  if (move.captured) details.push(`It captures a ${PIECE_NAMES[move.captured] ?? 'piece'}.`)
  if (move.san === 'O-O' || move.san === 'O-O-O') details.push('It castles to improve king safety.')
  if (move.promotion) details.push(`It promotes to a ${PIECE_NAMES[move.promotion] ?? 'piece'}.`)
  return details.length ? details.join(' ') : 'It does not give check or capture a piece immediately.'
}

export function getPositionTactics(fen: string) {
  const chess = new Chess(fen)
  const legalMoves = chess.moves({ verbose: true })
  const weaknesses: string[] = []

  for (const rank of chess.board()) {
    for (const piece of rank) {
      if (!piece || piece.type === 'k') continue
      const attackingColor = piece.color === 'w' ? 'b' : 'w'
      const attackers = chess.attackers(piece.square, attackingColor).length
      const defenders = chess.attackers(piece.square, piece.color).length
      if (attackers > defenders) {
        const color = piece.color === 'w' ? 'White' : 'Black'
        const pieceName = PIECE_NAMES[piece.type] ?? 'piece'
        weaknesses.push(`${color} ${pieceName} on ${piece.square} (${attackers} attackers, ${defenders} defenders)`)
      }
    }
  }

  return {
    sideToMove: chess.turn(),
    checks: legalMoves.filter((move) => move.san.includes('+') || move.san.includes('#')).map((move) => move.san),
    captures: legalMoves.filter((move) => move.captured).map((move) => move.san),
    weaknesses,
  }
}

export function evaluationAsCentipawns(evaluation: Evaluation): number {
  if (evaluation.mate !== null) return Math.sign(evaluation.mate) * 10000
  return evaluation.centipawns ?? 0
}

function isBookMove(moves: Move[], moveIndex: number): boolean {
  const playedLine = moves.slice(0, moveIndex + 1).map((move) => move.lan).join(' ')
  return OPENING_BOOK_LINES.some((line) => line.startsWith(playedLine))
}

export function getMoveInsight(move: Move, moves: Move[], moveIndex: number, before: Evaluation, after: Evaluation): MoveInsight {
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
