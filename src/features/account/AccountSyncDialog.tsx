import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from './useReviewSync'

type AccountSyncDialogProps = {
  configured: boolean
  user: User | null
  syncEnabled: boolean
  syncStatus: SyncStatus
  localReviewCount: number
  error: string
  onClose: () => void
  onSignIn: () => void
  onEnableSync: () => void
  onSkipSync: () => void
  onSyncNow: () => void
  onSignOut: () => void
}

export function AccountSyncDialog({
  configured,
  user,
  syncEnabled,
  syncStatus,
  localReviewCount,
  error,
  onClose,
  onSignIn,
  onEnableSync,
  onSkipSync,
  onSyncNow,
  onSignOut,
}: AccountSyncDialogProps) {
  return (
    <div className="account-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title">
        <button type="button" className="account-dialog-close" aria-label="Close account dialog" onClick={onClose}>×</button>
        <p className="section-label">NIKCHESS ACCOUNT</p>
        <h2 id="account-dialog-title">{user ? 'Review sync' : 'Your games, your choice'}</h2>
        {!configured ? (
          <div className="account-dialog-copy">
            <p>Guest analysis works without an account and stays in this browser. To enable cross-device sync, connect a Supabase project first.</p>
            <p>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then apply the included database migration. Setup steps are in the README.</p>
          </div>
        ) : !user ? (
          <>
            <div className="account-dialog-copy">
              <p>Keep using NIKCHESS as a guest. Your reviews are saved in this browser.</p>
              <p>Sign in with GitHub only when you want to sync reviews across devices. You choose whether to upload existing local reviews.</p>
            </div>
            <button type="button" className="primary-button account-primary-button" onClick={onSignIn}>
              Continue with GitHub
            </button>
          </>
        ) : syncEnabled ? (
          <>
            <div className="account-user-card">
              <span className="account-avatar" aria-hidden="true">{(user.email?.[0] ?? 'G').toUpperCase()}</span>
              <span><strong>{user.email ?? 'GitHub account'}</strong><small>Sync is on across devices</small></span>
            </div>
            <button type="button" className="primary-button account-primary-button" onClick={onSyncNow} disabled={syncStatus === 'syncing'}>
              {syncStatus === 'syncing' ? 'Syncing…' : 'Sync now'}
            </button>
            <button type="button" className="secondary-button account-secondary-button" onClick={onSignOut}>Sign out</button>
          </>
        ) : (
          <>
            <div className="account-dialog-copy">
              <p>Signed in as <strong>{user.email ?? 'your GitHub account'}</strong>.</p>
              <p>Turn on sync to upload the starting positions, move sequences, and evaluations from your {localReviewCount} local {localReviewCount === 1 ? 'review' : 'reviews'}, and merge them with your cloud reviews. Player names, PGN headers, and comments are not synced. Your best-depth review is kept when the same game exists in both places.</p>
              <p>You can keep analyzing on this device and enable sync later.</p>
            </div>
            <button type="button" className="primary-button account-primary-button" onClick={onEnableSync} disabled={syncStatus === 'syncing'}>
              {syncStatus === 'syncing' ? 'Merging reviews…' : 'Sync reviews across devices'}
            </button>
            <button type="button" className="secondary-button account-secondary-button" onClick={onSkipSync}>Not now</button>
            <button type="button" className="secondary-button account-secondary-button" onClick={onSignOut}>Sign out</button>
          </>
        )}
        {error && <p className="error-message account-dialog-error" role="alert">{error}</p>}
      </section>
    </div>
  )
}
