import { Chess } from 'chess.js'
import type { ImportedGame } from './types'

export function parsePgn(pgn: string): ImportedGame {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const moves = chess.history({ verbose: true })
  const headers = chess.header()
  const positions = moves.length > 0
    ? [moves[0].before, ...moves.map((move) => move.after)]
    : [headers.FEN ?? chess.fen()]

  return { headers, moves, positions }
}

export function getPrincipalVariationSan(fen: string, pv: string[]): string[] {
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

