import { useCallback, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SavedGameAnalysis } from '../chess/types'
import { listSavedGameAnalyses, saveGameAnalysis } from '../analysis/storage'
import { listCloudReviews, loadCloudReview, saveCloudReview, saveCloudReviews, supabase, supabaseConfigured } from './supabase'

type SyncPreference = 'enabled' | 'skipped' | null
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error'

function preferenceKey(userId: string) {
  return `nikchess-review-sync:${userId}`
}

function getPreference(userId: string): SyncPreference {
  const value = window.localStorage.getItem(preferenceKey(userId))
  return value === 'enabled' || value === 'skipped' ? value : null
}

function setPreference(userId: string, value: Exclude<SyncPreference, null>) {
  window.localStorage.setItem(preferenceKey(userId), value)
}

function chooseReview(current: SavedGameAnalysis, candidate: SavedGameAnalysis) {
  if (candidate.depth !== current.depth) return candidate.depth > current.depth ? candidate : current
  return candidate.savedAt > current.savedAt ? candidate : current
}

function mergeReviews(...groups: SavedGameAnalysis[][]) {
  const merged = new Map<string, SavedGameAnalysis>()
  for (const group of groups) {
    for (const review of group) {
      const current = merged.get(review.signature)
      merged.set(review.signature, current ? chooseReview(current, review) : review)
    }
  }
  return [...merged.values()]
}

export function useReviewSync() {
  const [user, setUser] = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(supabaseConfigured)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [localReviewCount, setLocalReviewCount] = useState(0)
  const [syncEnabled, setSyncEnabled] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [error, setError] = useState('')

  const syncReviews = useCallback(async (userId?: string) => {
    const targetUserId = userId ?? user?.id
    if (!targetUserId) return
    setSyncStatus('syncing')
    setError('')
    try {
      const [localReviews, cloudReviews] = await Promise.all([
        listSavedGameAnalyses(),
        listCloudReviews(targetUserId),
      ])
      const mergedReviews = mergeReviews(localReviews, cloudReviews)
      await Promise.all(mergedReviews.map((review) => saveGameAnalysis(review)))
      await saveCloudReviews(targetUserId, mergedReviews)
      setLocalReviewCount(mergedReviews.length)
      setSyncStatus('synced')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not sync reviews.'
      setError(message)
      setSyncStatus('error')
      throw cause
    }
  }, [user?.id])

  useEffect(() => {
    if (!supabase) return

    let active = true
    void supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return
        if (sessionError) setError(`Could not restore your sign-in: ${sessionError.message}`)
        setUser(data.session?.user ?? null)
        setAuthLoading(false)
      })
      .catch((cause: unknown) => {
        if (!active) return
        setError(cause instanceof Error ? `Could not restore your sign-in: ${cause.message}` : 'Could not restore your sign-in.')
        setAuthLoading(false)
      })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setAuthLoading(false)
      if (!session) {
        setSyncEnabled(false)
        setSyncStatus('idle')
      }
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!user || authLoading) return
    try {
      const preference = getPreference(user.id)
      if (preference === 'enabled') {
        // The preference is persisted outside React and must hydrate after auth resolves.
        // oxlint-disable-next-line react/set-state-in-effect
        setSyncEnabled(true)
        setDialogOpen(false)
        void syncReviews(user.id).catch(() => undefined)
      } else if (preference === 'skipped') {
        setSyncEnabled(false)
      } else {
        setSyncEnabled(false)
        setDialogOpen(true)
        void listSavedGameAnalyses()
          .then((reviews) => setLocalReviewCount(reviews.length))
          .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not count local reviews.'))
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read your sync preference.')
      setDialogOpen(true)
    }
  }, [authLoading, syncReviews, user])

  const signInWithGitHub = useCallback(async () => {
    if (!supabase) {
      setError('Cloud sync is not configured. Add the Supabase settings described in the README first.')
      return
    }
    setError('')
    try {
      const { error: signInError } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: window.location.origin },
      })
      if (signInError) setError(`Could not start GitHub sign-in: ${signInError.message}`)
    } catch (cause) {
      setError(cause instanceof Error
        ? `Could not start GitHub sign-in: ${cause.message}`
        : 'Could not start GitHub sign-in.')
    }
  }, [])

  const enableSync = useCallback(async () => {
    if (!user) return
    try {
      await syncReviews(user.id)
    } catch {
      return
    }
    try {
      setPreference(user.id, 'enabled')
      setSyncEnabled(true)
      setDialogOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your sync preference.')
    }
  }, [syncReviews, user])

  const skipSync = useCallback(() => {
    if (user) {
      try {
        setPreference(user.id, 'skipped')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save your sync preference.')
        return
      }
    }
    setDialogOpen(false)
  }, [user])

  const closeDialog = useCallback(() => {
    if (user && !syncEnabled) {
      skipSync()
      return
    }
    setDialogOpen(false)
  }, [skipSync, syncEnabled, user])

  const saveReview = useCallback(async (review: SavedGameAnalysis) => {
    if (!user || !syncEnabled) return null
    setSyncStatus('syncing')
    setError('')
    try {
      const cloudReview = await loadCloudReview(user.id, review.signature)
      const bestReview = cloudReview ? chooseReview(cloudReview, review) : review
      await saveGameAnalysis(bestReview)
      if (bestReview === review) await saveCloudReview(user.id, bestReview)
      setSyncStatus('synced')
      return bestReview
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not sync this review.'
      setError(message)
      setSyncStatus('error')
      throw cause
    }
  }, [syncEnabled, user])

  const signOut = useCallback(async () => {
    if (!supabase) return
    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) setError(`Could not sign out: ${signOutError.message}`)
      else setDialogOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? `Could not sign out: ${cause.message}` : 'Could not sign out.')
    }
  }, [])

  const openDialog = useCallback(() => {
    setDialogOpen(true)
  }, [])

  return {
    user,
    authLoading,
    configured: supabaseConfigured,
    dialogOpen,
    localReviewCount,
    syncEnabled,
    syncStatus,
    error,
    openDialog,
    closeDialog,
    signInWithGitHub,
    enableSync,
    skipSync,
    syncNow: () => syncReviews(),
    saveReview,
    signOut,
  }
}
