import type { CandidateMove, Evaluation, ImportedGame, SavedGameAnalysis } from '../chess/types'

const DATABASE_NAME = 'nikchess-analysis'
const DATABASE_VERSION = 1
const STORE_NAME = 'game-reviews'

export function getGameAnalysisSignature(game: ImportedGame): string {
  return `${game.positions[0] ?? ''}|${game.moves.map((move) => move.lan).join(' ')}`
}

export function getAnalysisRecordId(signature: string): string {
  let hash = 2166136261
  for (let index = 0; index < signature.length; index += 1) {
    hash = Math.imul(hash ^ signature.charCodeAt(index), 16777619)
  }
  return `game-${(hash >>> 0).toString(16)}`
}

export function isSavedGameAnalysis(value: unknown): value is SavedGameAnalysis {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<SavedGameAnalysis>
  if (
    typeof record.id !== 'string'
    || typeof record.signature !== 'string'
    || record.signature.length === 0
    || typeof record.depth !== 'number'
    || !Number.isFinite(record.depth)
    || record.depth <= 0
    || typeof record.savedAt !== 'number'
    || !Number.isFinite(record.savedAt)
    || !record.evaluations
    || typeof record.evaluations !== 'object'
  ) return false

  return Object.entries(record.evaluations).every(([ply, evaluation]) => (
    /^\d+$/.test(ply) && isEvaluation(evaluation)
  ))
}

function isEvaluation(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const evaluation = value as Partial<Evaluation>
  return isNullableFiniteNumber(evaluation.centipawns)
    && isNullableFiniteNumber(evaluation.mate)
    && typeof evaluation.bestMove === 'string'
    && typeof evaluation.depth === 'number'
    && Number.isFinite(evaluation.depth)
    && (evaluation.sideToMove === 'w' || evaluation.sideToMove === 'b')
    && Array.isArray(evaluation.candidates)
    && evaluation.candidates.every(isCandidateMove)
}

function isCandidateMove(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<CandidateMove>
  return typeof candidate.move === 'string'
    && isNullableFiniteNumber(candidate.centipawns)
    && isNullableFiniteNumber(candidate.mate)
    && typeof candidate.depth === 'number'
    && Number.isFinite(candidate.depth)
    && Array.isArray(candidate.pv)
    && candidate.pv.every((move) => typeof move === 'string')
    && typeof candidate.multiPv === 'number'
    && Number.isFinite(candidate.multiPv)
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support local analysis storage.'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    let settled = false
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => {
      if (settled) {
        request.result.close()
        return
      }
      settled = true
      resolve(request.result)
    }
    request.onerror = () => {
      if (settled) return
      settled = true
      reject(request.error ?? new Error('Could not open local analysis storage.'))
    }
    request.onblocked = () => {
      if (settled) return
      settled = true
      reject(new Error('Local analysis storage is blocked by another browser tab.'))
    }
  })
}

export async function listSavedGameAnalyses(): Promise<SavedGameAnalysis[]> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction
    try {
      transaction = database.transaction(STORE_NAME, 'readonly')
    } catch (cause) {
      database.close()
      reject(cause instanceof Error ? cause : new Error('Could not read saved game analyses.'))
      return
    }

    const records: SavedGameAnalysis[] = []
    const request = transaction.objectStore(STORE_NAME).openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const result: unknown = cursor.value
      if (isSavedGameAnalysis(result)) records.push(result)
      cursor.continue()
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(records)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not read saved game analyses.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Reading saved game analyses was aborted.'))
    }
  })
}

export async function loadSavedGameAnalysis(signature: string): Promise<SavedGameAnalysis | null> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction
    try {
      transaction = database.transaction(STORE_NAME, 'readonly')
    } catch (cause) {
      database.close()
      reject(cause instanceof Error ? cause : new Error('Could not read the saved game analysis.'))
      return
    }

    let saved: SavedGameAnalysis | null = null
    const request = transaction.objectStore(STORE_NAME).get(getAnalysisRecordId(signature))
    request.onsuccess = () => {
      const result: unknown = request.result
      if (isSavedGameAnalysis(result) && result.signature === signature) saved = result
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(saved)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not read the saved game analysis.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Reading the saved game analysis was aborted.'))
    }
  })
}

export async function saveGameAnalysis(record: SavedGameAnalysis): Promise<void> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction
    try {
      transaction = database.transaction(STORE_NAME, 'readwrite')
    } catch (cause) {
      database.close()
      reject(cause instanceof Error ? cause : new Error('Could not save the game analysis.'))
      return
    }

    transaction.objectStore(STORE_NAME).put(record)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not save the game analysis.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Saving the game analysis was aborted.'))
    }
  })
}
