import type { ImportedGame, SavedGameAnalysis } from '../chess/types'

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

function isSavedGameAnalysis(value: unknown): value is SavedGameAnalysis {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<SavedGameAnalysis>
  return typeof record.id === 'string'
    && typeof record.signature === 'string'
    && typeof record.depth === 'number'
    && typeof record.savedAt === 'number'
    && Boolean(record.evaluations && typeof record.evaluations === 'object')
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
