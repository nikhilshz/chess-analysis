import { Chess } from 'chess.js'
import type { CandidateMove, Evaluation } from '../chess/types'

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

export function analyzeFen(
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
