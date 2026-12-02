import { Chess } from 'chess.js'
import type { AnalysisVariationNode, ImportedGame } from './types'

export function addAnalysisVariationPath(
  nodes: AnalysisVariationNode[],
  moves: ImportedGame['moves'],
): AnalysisVariationNode[] {
  const [move, ...remainingMoves] = moves
  if (!move) return nodes

  const matchingNode = nodes.find((node) => node.move.lan === move.lan)
  if (!matchingNode) {
    return [...nodes, {
      move,
      children: addAnalysisVariationPath([], remainingMoves),
    }]
  }

  return nodes.map((node) => node === matchingNode
    ? { ...node, children: addAnalysisVariationPath(node.children, remainingMoves) }
    : node)
}

export function parsePgn(pgn: string): ImportedGame {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const moves = chess.history({ verbose: true })
  const headers = chess.header()
  const positions = moves.length > 0
    ? [moves[0].before, ...moves.map((move) => move.after)]
    : [headers.FEN ?? chess.fen()]
  const clocksByFen = new Map(
    chess.getComments().flatMap(({ fen, comment }) => {
      const clock = comment.match(/\[%clk\s+([^\]]+)\]/i)?.[1]?.trim()
      return clock ? [[fen, clock] as const] : []
    }),
  )
  const clocks: { white: string | null; black: string | null }[] = [{ white: null, black: null }]
  for (const move of moves) {
    const previous = clocks.at(-1) ?? { white: null, black: null }
    const clock = clocksByFen.get(move.after) ?? null
    clocks.push({
      white: move.color === 'w' ? clock ?? previous.white : previous.white,
      black: move.color === 'b' ? clock ?? previous.black : previous.black,
    })
  }

  return { headers, moves, positions, clocks }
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

