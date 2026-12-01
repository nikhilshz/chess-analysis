import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Chess, type Move } from 'chess.js'
import { ChessiroCanvas, resolvePieceImageSrc, type PieceRenderer } from 'chessiro-canvas'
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
}

type EngineStatus = 'loading' | 'ready' | 'error'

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

function readEvaluation(line: string, sideToMove: 'w' | 'b'): Evaluation | null {
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/)
  if (!scoreMatch) return null

  const depthMatch = line.match(/\bdepth\s+(\d+)/)
  const score = Number(scoreMatch[2])
  const sign = sideToMove === 'w' ? 1 : -1

  return {
    centipawns: scoreMatch[1] === 'cp' ? score * sign : null,
    mate: scoreMatch[1] === 'mate' ? score * sign : null,
    bestMove: '',
    depth: depthMatch ? Number(depthMatch[1]) : 0,
    sideToMove,
  }
}

function analyzeFen(worker: Worker, fen: string, depth: number): Promise<Evaluation> {
  return new Promise((resolve) => {
    let latest: Evaluation = {
      centipawns: null,
      mate: null,
      bestMove: '',
      depth: 0,
      sideToMove: fen.split(' ')[1] === 'b' ? 'b' : 'w',
    }

    const handleMessage = (event: MessageEvent<string>) => {
      const line = String(event.data)
      if (line.startsWith('info ')) {
        const evaluation = readEvaluation(line, latest.sideToMove)
        if (evaluation) latest = { ...latest, ...evaluation }
      }

      if (line.startsWith('bestmove ')) {
        latest.bestMove = line.split(/\s+/)[1] ?? ''
        worker.removeEventListener('message', handleMessage)
        resolve(latest)
      }
    }

    worker.addEventListener('message', handleMessage)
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

function App() {
  const [pgn, setPgn] = useState(SAMPLE_PGN)
  const [game, setGame] = useState<ImportedGame | null>(null)
  const [selectedPly, setSelectedPly] = useState(0)
  const [error, setError] = useState('')
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading')
  const [engineError, setEngineError] = useState('')
  const [depth, setDepth] = useState(12)
  const [evaluations, setEvaluations] = useState<Record<number, Evaluation>>({})
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({ done: 0, total: 0 })
  const workerRef = useRef<Worker | null>(null)
  const runIdRef = useRef(0)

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
  const currentMove = game && selectedPly > 0 ? game.moves[selectedPly - 1] : null
  const currentEvaluation = evaluations[selectedPly]
  const gameLabel = useMemo(() => {
    if (!game) return 'Paste a PGN to get started'
    const players = [game.headers.White, game.headers.Black]
      .filter((player): player is string => Boolean(player))
      .join(' vs ')
    return players || game.headers.Event || 'Imported game'
  }, [game])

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
      setSelectedPly(0)
      setEvaluations({})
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

    try {
      for (let index = 0; index < plies.length; index += 1) {
        if (runId !== runIdRef.current) break
        const ply = plies[index]
        const evaluation = await analyzeFen(worker, game.positions[ply], depth)
        if (runId !== runIdRef.current) break

        setEvaluations((current) => ({ ...current, [ply]: evaluation }))
        setAnalysisProgress({ done: index + 1, total: plies.length })
      }
    } catch (cause) {
      setEngineError(cause instanceof Error ? cause.message : 'Analysis failed.')
      setEngineStatus('error')
    } finally {
      if (runId === runIdRef.current) setAnalyzing(false)
    }
  }

  function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    importGame()
  }

  function handlePrevious() {
    setSelectedPly((ply) => Math.max(0, ply - 1))
  }

  function handleNext() {
    setSelectedPly((ply) => Math.min(game ? game.moves.length : 0, ply + 1))
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Local Chess Analysis home">
          <span className="brand-mark">♞</span>
          <span>LOCAL<span className="brand-light">CHESS</span></span>
        </a>
        <div className={`engine-indicator ${engineStatus}`}>
          <span className="status-dot" />
          {engineStatus === 'ready' ? 'Stockfish ready' : engineStatus === 'error' ? 'Engine error' : 'Starting Stockfish'}
        </div>
      </header>

      <section className="page-heading">
        <div>
          <p className="eyebrow">PRIVATE BY DESIGN · RUNS ON THIS DEVICE</p>
          <h1>Review your game.</h1>
          <p className="subtitle">Paste a PGN, replay the moves, and analyze positions with Stockfish running locally in your browser.</p>
        </div>
      </section>

      <section className="workspace">
        <div className="board-panel">
          <div className="game-heading">
            <div>
              <span className="section-label">GAME</span>
              <h2>{gameLabel}</h2>
            </div>
            {game?.headers.Result && <span className="result-pill">{game.headers.Result}</span>}
          </div>

          <div className="board-frame">
            <ChessiroCanvas
              position={currentFen}
              interactive={false}
              lastMove={currentMove ? { from: currentMove.from, to: currentMove.to } : null}
              showAnimations={false}
              showMargin={false}
              boardRadius={2}
              theme={{
                id: 'mist-blue',
                name: 'Mist Blue',
                darkSquare: '#7898aa',
                lightSquare: '#dce8ec',
                margin: '#5e432f',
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

          <div className="board-controls">
            <div className="navigation-buttons">
              <button type="button" className="icon-button" onClick={() => setSelectedPly(0)} disabled={!game || selectedPly === 0} aria-label="First move">|‹</button>
              <button type="button" className="icon-button" onClick={handlePrevious} disabled={!game || selectedPly === 0} aria-label="Previous move">‹</button>
              <span className="ply-count">{selectedPly} / {game?.moves.length ?? 0}</span>
              <button type="button" className="icon-button" onClick={handleNext} disabled={!game || selectedPly >= (game?.moves.length ?? 0)} aria-label="Next move">›</button>
              <button type="button" className="icon-button" onClick={() => setSelectedPly(game?.moves.length ?? 0)} disabled={!game || selectedPly >= (game?.moves.length ?? 0)} aria-label="Last move">›|</button>
            </div>
            <div className="eval-chip">
              <span className="eval-label">EVAL</span>
              <strong>{formatEvaluation(currentEvaluation)}</strong>
              {currentEvaluation && <span className="eval-depth">d{currentEvaluation.depth}</span>}
            </div>
          </div>

          <div className="current-analysis">
            <div>
              <span className="section-label">BEST MOVE</span>
              <strong className="best-move">{currentEvaluation?.bestMove || 'Analyze this position'}</strong>
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => analyzePositions([selectedPly])}
              disabled={!game || engineStatus !== 'ready' || analyzing}
            >
              Analyze position
            </button>
          </div>

          {game && (
            <div className="move-list-section">
              <div className="list-heading">
                <span className="section-label">MOVES</span>
                <span className="muted">{game.moves.length} plies</span>
              </div>
              <div className="move-list">
                <button
                  type="button"
                  className={`move-item start-item ${selectedPly === 0 ? 'selected' : ''}`}
                  onClick={() => setSelectedPly(0)}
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
                      onClick={() => setSelectedPly(ply)}
                    >
                      <span className="move-number">{move.color === 'w' ? `${moveNumber}.` : `${moveNumber}...`}</span>
                      <span className="move-san" aria-label={`${side} ${move.san}`}>{move.san}</span>
                      <span className="move-evaluation">{formatEvaluation(evaluations[ply])}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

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
            <p className="card-description">The engine runs on your device. Your PGN is not sent to a server.</p>

            <label className="depth-control">
              <span>Search depth</span>
              <select value={depth} onChange={(event) => setDepth(Number(event.target.value))} disabled={analyzing}>
                <option value={10}>10 · quick</option>
                <option value={12}>12 · balanced</option>
                <option value={16}>16 · deeper</option>
                <option value={20}>20 · deepest</option>
              </select>
            </label>

            <button
              type="button"
              className="primary-button analyze-button"
              onClick={() => analyzePositions(game ? game.positions.map((_, ply) => ply) : [])}
              disabled={!game || engineStatus !== 'ready' || analyzing}
            >
              {analyzing ? 'Analyzing…' : 'Analyze full game'}
              {!analyzing && <span aria-hidden="true">↗</span>}
            </button>
            {analyzing && (
              <div className="progress-area" aria-live="polite">
                <div className="progress-copy"><span>Analyzing positions</span><span>{analysisProgress.done}/{analysisProgress.total}</span></div>
                <div className="progress-track"><span style={{ width: `${analysisProgress.total ? (analysisProgress.done / analysisProgress.total) * 100 : 0}%` }} /></div>
                <button type="button" className="stop-button" onClick={stopAnalysis}>Stop analysis</button>
              </div>
            )}
            {engineError && <p className="error-message" role="alert">{engineError}</p>}
            <div className="privacy-note"><span aria-hidden="true">●</span> Analysis stays on this device</div>
          </section>

          <section className="how-card">
            <span className="section-label">HOW IT WORKS</span>
            <p>PGN parsing uses chess.js. The board is powered by chessiro-canvas. Stockfish searches positions locally via WebAssembly.</p>
          </section>
        </aside>
      </section>

      <footer className="footer">
        <span>LOCAL CHESS ANALYSIS</span>
        <span>Stockfish is distributed under GPL-3.0 · See <a href="/engines/LICENSE" target="_blank" rel="noreferrer">license</a></span>
      </footer>
    </main>
  )
}

export default App
