import { useCallback, useEffect, useRef, useState } from 'react'
import type { EngineStatus } from '../chess/types'

export function useStockfishEngine() {
  const [status, setStatus] = useState<EngineStatus>('loading')
  const [error, setError] = useState('')
  const workerRef = useRef<Worker | null>(null)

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
          setError(cause instanceof Error ? cause.message : 'Stockfish could not be initialized.')
          setStatus('error')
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
          setStatus('ready')
        }
      }
      engine.onerror = () => {
        setError('Stockfish could not start. Check that the local WASM files are present and reload the page.')
        setStatus('error')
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

  const reportError = useCallback((cause: unknown, fallback: string) => {
    setError(cause instanceof Error ? cause.message : fallback)
    setStatus('error')
  }, [])

  return { status, error, workerRef, reportError }
}
