import { createClient } from '@supabase/supabase-js'
import type { SavedGameAnalysis } from '../chess/types'
import { isSavedGameAnalysis } from '../analysis/storage'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null
export const supabaseConfigured = supabase !== null

function parseCloudReview(value: unknown): SavedGameAnalysis {
  if (!value || typeof value !== 'object') {
    throw new Error('A saved cloud review has an invalid format.')
  }
  const row = value as Record<string, unknown>
  const record: unknown = {
    id: row.record_id,
    signature: row.signature,
    depth: row.depth,
    savedAt: row.saved_at,
    evaluations: row.evaluations,
  }
  if (!isSavedGameAnalysis(record)) {
    throw new Error('A saved cloud review has an invalid format.')
  }
  return record
}

export async function listCloudReviews(userId: string): Promise<SavedGameAnalysis[]> {
  if (!supabase) throw new Error('Cloud sync is not configured.')

  const { data, error } = await supabase
    .from('game_reviews')
    .select('record_id, signature, depth, saved_at, evaluations')
    .eq('user_id', userId)
  if (error) throw new Error(`Could not load cloud reviews: ${error.message}`)

  return data.map(parseCloudReview)
}

export async function loadCloudReview(userId: string, signature: string): Promise<SavedGameAnalysis | null> {
  if (!supabase) throw new Error('Cloud sync is not configured.')

  const { data, error } = await supabase
    .from('game_reviews')
    .select('record_id, signature, depth, saved_at, evaluations')
    .eq('user_id', userId)
    .eq('signature', signature)
    .maybeSingle()
  if (error) throw new Error(`Could not load the cloud review: ${error.message}`)
  return data ? parseCloudReview(data) : null
}

export async function saveCloudReviews(userId: string, records: SavedGameAnalysis[]): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.')
  if (records.length === 0) return

  const rows = records.map((record) => ({
    user_id: userId,
    record_id: record.id,
    signature: record.signature,
    depth: record.depth,
    saved_at: record.savedAt,
    evaluations: record.evaluations,
  }))
  const { error } = await supabase
    .from('game_reviews')
    .upsert(rows, { onConflict: 'user_id,signature' })
  if (error) throw new Error(`Could not save cloud reviews: ${error.message}`)
}

export async function saveCloudReview(userId: string, record: SavedGameAnalysis): Promise<void> {
  await saveCloudReviews(userId, [record])
}
