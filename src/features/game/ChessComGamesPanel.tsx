import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  fetchChessComPlayerGames,
  type ChessComGame,
  type ChessComPlayerGames,
} from './chessCom'

type ChessComGamesPanelProps = {
  openedGames: ReadonlySet<string>
  onLoadGame: (game: ChessComGame) => void
  onUsernameChange: (username: string) => void
}

const RATING_TYPES = [
  ['chess_bullet', 'Bullet'],
  ['chess_blitz', 'Blitz'],
  ['chess_rapid', 'Rapid'],
  ['chess_daily', 'Daily'],
] as const

const DRAW_RESULTS = new Set([
  'agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient',
])

function getOpeningName(game: ChessComGame): string {
  const pgnOpening = game.pgn.match(/^\[Opening\s+"([^"]+)"\]/m)?.[1]
  if (pgnOpening) return pgnOpening
  const ecoUrl = game.pgn.match(/^\[ECOUrl\s+"([^"]+)"\]/m)?.[1]
  if (ecoUrl) {
    const slug = ecoUrl.split('/').filter(Boolean).at(-1)
    if (slug) return decodeURIComponent(slug).replace(/-/g, ' ')
  }
  return game.eco ? `Opening ${game.eco.split('/').filter(Boolean).at(-1)}` : 'Opening not recorded'
}

function getPlayerResult(game: ChessComGame, username: string): 'win' | 'draw' | 'loss' {
  const player = game.white.username.toLowerCase() === username.toLowerCase() ? game.white : game.black
  if (player.result === 'win') return 'win'
  if (DRAW_RESULTS.has(player.result)) return 'draw'
  return 'loss'
}

function formatGameDate(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function ChessComGamesPanel({ openedGames, onLoadGame, onUsernameChange }: ChessComGamesPanelProps) {
  const [username, setUsername] = useState('')
  const [result, setResult] = useState<ChessComPlayerGames | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [resultFilter, setResultFilter] = useState<'all' | 'win' | 'draw' | 'loss'>('all')
  const [timeFilter, setTimeFilter] = useState<'all' | 'bullet' | 'blitz' | 'rapid' | 'daily'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'opened' | 'not-opened'>('all')
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortControllerRef.current?.abort(), [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller
    setLoading(true)
    setError('')
    setResult(null)

    try {
      const playerGames = await fetchChessComPlayerGames(username, controller.signal)
      setResult(playerGames)
      setUsername(playerGames.username)
      onUsernameChange(playerGames.username)
    } catch (cause) {
      if (controller.signal.aborted) return
      setError(cause instanceof Error
        ? cause.message
        : 'Could not load public Chess.com games. Check your connection and try again.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const displayName = result?.profile.name || result?.profile.username
  const filteredGames = result?.games.filter((game) => {
    const outcome = getPlayerResult(game, result.username)
    const gameText = `${game.white.username} ${game.black.username} ${getOpeningName(game)}`.toLowerCase()
    const opened = openedGames.has(game.url)
    return (resultFilter === 'all' || outcome === resultFilter)
      && (timeFilter === 'all' || game.time_class.toLowerCase() === timeFilter)
      && (statusFilter === 'all' || (statusFilter === 'opened' ? opened : !opened))
      && gameText.includes(searchText.trim().toLowerCase())
  }) ?? []

  return (
    <section className="chesscom-import" aria-label="Import public games from Chess.com">
      <div className="chesscom-heading">
        <div>
          <span className="section-label">CHESS.COM PUBLIC GAMES</span>
        </div>
        {result && (
          <a href={result.profile.url} target="_blank" rel="noreferrer" className="chesscom-profile-link">
            View profile ↗
          </a>
        )}
      </div>
      <form className="chesscom-search" onSubmit={(event) => void handleSubmit(event)}>
        <label className="visually-hidden" htmlFor="chesscom-username">Chess.com username</label>
        <input
          id="chesscom-username"
          value={username}
          onChange={(event) => {
            const value = event.target.value
            setUsername(value)
            onUsernameChange(value)
          }}
          placeholder="Enter Chess.com username"
          autoComplete="off"
          maxLength={64}
          required
        />
        <button type="submit" className="primary-button" disabled={loading}>
          {loading ? 'Loading…' : 'Find games'}
        </button>
      </form>
      {error && <p className="error-message" role="alert">{error}</p>}
      {result && (
        <div className="chesscom-results">
          <div className="chesscom-player-summary">
            {result.profile.avatar && <img src={result.profile.avatar} alt="" />}
            <div className="chesscom-profile-details">
              <div className="chesscom-player-identity">
                <strong>{displayName}{result.profile.title ? ` · ${result.profile.title}` : ''}</strong>
                <span>@{result.profile.username}</span>
              </div>
              <div className="chesscom-profile-stats">
                {typeof result.profile.followers === 'number' && (
                  <span className="chesscom-followers">{result.profile.followers.toLocaleString()} followers</span>
                )}
                {result.stats && (
                  <div className="chesscom-ratings" aria-label="Public ratings">
                    {RATING_TYPES.map(([type, label]) => {
                      const rating = result.stats?.[type]?.last?.rating
                      return typeof rating === 'number' ? (
                        <div className="chesscom-rating" key={type}>
                          <span>{label}</span>
                          <strong>{rating}</strong>
                        </div>
                      ) : null
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="chesscom-games-heading">
            <strong>Recent standard games</strong>
            <div className="chesscom-games-actions">
              <span>{filteredGames.length} of {result.games.length}</span>
              <button
                type="button"
                className={`chesscom-filter-toggle ${filtersOpen ? 'active' : ''}`}
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
              >
                Filters <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </div>
          {filtersOpen && (
            <div className="chesscom-filter-panel">
              <label className="chesscom-filter-search">
                <span>Search opponent or opening</span>
                <input
                  type="search"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Opponent or opening name"
                />
              </label>
              <label>
                <span>Review status</span>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
                  <option value="all">All games</option>
                  <option value="not-opened">Not opened</option>
                  <option value="opened">Opened here</option>
                </select>
              </label>
              <label>
                <span>Result</span>
                <select value={resultFilter} onChange={(event) => setResultFilter(event.target.value as typeof resultFilter)}>
                  <option value="all">Any result</option>
                  <option value="win">Won</option>
                  <option value="draw">Drew</option>
                  <option value="loss">Lost</option>
                </select>
              </label>
              <label>
                <span>Time control</span>
                <select value={timeFilter} onChange={(event) => setTimeFilter(event.target.value as typeof timeFilter)}>
                  <option value="all">All time controls</option>
                  <option value="bullet">Bullet</option>
                  <option value="blitz">Blitz</option>
                  <option value="rapid">Rapid</option>
                  <option value="daily">Daily</option>
                </select>
              </label>
              <button
                type="button"
                className="chesscom-reset-filters"
                onClick={() => {
                  setSearchText('')
                  setResultFilter('all')
                  setTimeFilter('all')
                  setStatusFilter('all')
                }}
              >
                Reset filters
              </button>
            </div>
          )}
          {filteredGames.length ? (
            <div className="chesscom-games-list">
              {filteredGames.map((game) => {
                const outcome = getPlayerResult(game, result.username)
                const hasOpened = openedGames.has(game.url)
                return (
                  <button
                    type="button"
                    className={`chesscom-game ${hasOpened ? 'opened' : ''}`}
                    key={game.url}
                    onClick={() => onLoadGame(game)}
                    title="Load this game into local analysis"
                  >
                    <span className="chesscom-game-topline">
                      <span>{game.time_class} · {game.time_control}</span>
                      <span className={`chesscom-result ${outcome}`}>{outcome}</span>
                    </span>
                    <span className="chesscom-game-player">
                      <span>{game.white.username}</span>
                      <strong>{game.white.rating ?? '—'}</strong>
                    </span>
                    <span className="chesscom-game-player">
                      <span>{game.black.username}</span>
                      <strong>{game.black.rating ?? '—'}</strong>
                    </span>
                    <span className="chesscom-game-opening">{getOpeningName(game)}</span>
                    <span className="chesscom-game-bottomline">
                      <span>{formatGameDate(game.end_time)}</span>
                      <span>{hasOpened ? 'Analyze again →' : 'Analyze game →'}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="chesscom-empty">
              {result.games.length
                ? 'No games match these filters.'
                : 'No recent public standard chess games found for this player.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
