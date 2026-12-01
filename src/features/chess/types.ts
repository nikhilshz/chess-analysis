import type { Move } from 'chess.js'

export type ImportedGame = {
  headers: Record<string, string | null>
  moves: Move[]
  positions: string[]
}

export type Evaluation = {
  centipawns: number | null
  mate: number | null
  bestMove: string
  depth: number
  sideToMove: 'w' | 'b'
  candidates: CandidateMove[]
}

export type CandidateMove = {
  move: string
  centipawns: number | null
  mate: number | null
  depth: number
  pv: string[]
  multiPv: number
}

export type EngineStatus = 'loading' | 'ready' | 'error'
export type MoveGrade = 'Book' | 'Brilliant' | 'Great' | 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder'

export type MoveInsight = {
  grade: MoveGrade
  accuracy: number
  centipawnLoss: number
}

export type MoveReference = {
  label: string
  plies: number[]
}

export type SavedGameAnalysis = {
  id: string
  signature: string
  depth: number
  savedAt: number
  evaluations: Record<number, Evaluation>
}

export type Exploration = {
  fen: string
  moves: Move[]
  anchorPly: number
}

export type OpeningEntry = {
  eco: string
  name: string
  pgn: string
  moves: string[]
  positions: string[]
}

export type OpeningGroup = {
  name: string
  eco: string
  variants: OpeningEntry[]
}

export type AppView = 'home' | 'free' | 'pgn' | 'openings'
export type BoardOrientation = 'white' | 'black'
export type AppTheme = 'light' | 'dark'
export type ReviewTab = 'engine' | 'moves' | 'accuracy' | 'chat'

export type ChatMessage = {
  id: number
  role: 'assistant' | 'user'
  content: string
}
