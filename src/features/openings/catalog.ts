import { Chess, type Move } from 'chess.js'
import type { OpeningEntry } from '../chess/types'

export const OPENING_DATA_FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']

export const POPULAR_OPENING_TERMS = [
  'sicilian', 'ruy lopez', 'italian game', 'french defense', 'caro-kann',
  'queen\'s gambit', 'king\'s indian defense', 'nimzo-indian', 'english opening',
  'scandinavian', 'slav defense', 'grünfeld', 'scotch game', 'catalan',
  'pirc defense', 'petrov', 'dutch defense', 'vienna game', 'king\'s gambit',
  'réti opening', 'alekhine', 'modern defense', 'benoni defense',
]

const BLACK_OPENING_PATTERN = /defen[cs]e|sicilian|french|caro.?kann|scandinavian|ale[kx]hine|pirc|modern|slav|gr[uü]nfeld|indian|petrov|philidor|dutch|benoni|owen|countergambit|counterattack|declined|accepted/i

export function isBlackOpening(name: string): boolean {
  const familyName = name.split(':')[0]
  if (/opening|king's indian attack/i.test(familyName)) return false
  return BLACK_OPENING_PATTERN.test(familyName)
}

export function parseOpeningCatalog(files: string[]): OpeningEntry[] {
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

export function getOpeningForMoves(moves: Move[], catalog: OpeningEntry[]): OpeningEntry | null {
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
