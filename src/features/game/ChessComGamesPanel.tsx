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

const USERNAME_HISTORY_KEY = 'nikchess:chesscom-usernames'
const MAX_USERNAME_HISTORY = 10
const GAMES_CACHE_KEY = 'nikchess:chesscom-games'
const MAX_CACHED_PLAYERS = 10

type CachedPlayerGames = {
  username: string
  cachedAt: number
  result: ChessComPlayerGames
}

type ChessComGamesCache = {
  lastUsername: string
  entries: CachedPlayerGames[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isChessComPlayer(value: unknown): boolean {
  return isRecord(value)
    && typeof value.username === 'string'
    && typeof value.result === 'string'
    && (value.rating === undefined || typeof value.rating === 'number')
}

function isChessComGame(value: unknown): boolean {
  return isRecord(value)
    && typeof value.url === 'string'
    && typeof value.pgn === 'string'
    && typeof value.end_time === 'number'
    && typeof value.time_class === 'string'
    && typeof value.time_control === 'string'
    && isChessComPlayer(value.white)
    && isChessComPlayer(value.black)
}

function isChessComPlayerGames(value: unknown): value is ChessComPlayerGames {
  return isRecord(value)
    && typeof value.username === 'string'
    && isRecord(value.profile)
    && typeof value.profile.username === 'string'
    && typeof value.profile.url === 'string'
    && (value.stats === null || isRecord(value.stats))
    && Array.isArray(value.games)
    && value.games.every(isChessComGame)
}

function isCachedPlayerGames(value: unknown): value is CachedPlayerGames {
  return isRecord(value)
    && typeof value.username === 'string'
    && typeof value.cachedAt === 'number'
    && isChessComPlayerGames(value.result)
}

function readGamesCache(): { cache: ChessComGamesCache; error: string } {
  let saved: string | null
  try {
    saved = window.localStorage.getItem(GAMES_CACHE_KEY)
  } catch {
    return {
      cache: { lastUsername: '', entries: [] },
      error: 'Could not read the saved Chess.com games cache. Searches will still work.',
    }
  }
  if (!saved) return { cache: { lastUsername: '', entries: [] }, error: '' }

  try {
    const parsed: unknown = JSON.parse(saved)
    if (!isRecord(parsed) || typeof parsed.lastUsername !== 'string' || !Array.isArray(parsed.entries)) {
      return {
        cache: { lastUsername: '', entries: [] },
        error: 'Saved Chess.com games cache is invalid. Searches will still work.',
      }
    }
    return {
      cache: {
        lastUsername: parsed.lastUsername,
        entries: parsed.entries.filter(isCachedPlayerGames).slice(0, MAX_CACHED_PLAYERS),
      },
      error: '',
    }
  } catch {
    return {
      cache: { lastUsername: '', entries: [] },
      error: 'Saved Chess.com games cache could not be read. Searches will still work.',
    }
  }
}

function saveGamesCache(cache: ChessComGamesCache): string {
  try {
    window.localStorage.setItem(GAMES_CACHE_KEY, JSON.stringify(cache))
    return ''
  } catch {
    return 'Games loaded, but could not be saved to this browser for later.'
  }
}

function getUsernameHistory(): { usernames: string[]; error: string } {
  let saved: string | null
  try {
    saved = window.localStorage.getItem(USERNAME_HISTORY_KEY)
  } catch {
    return { usernames: [], error: 'Could not read saved Chess.com usernames. New searches will still work.' }
  }
  if (!saved) return { usernames: [], error: '' }

  try {
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed)) {
      return { usernames: [], error: 'Saved Chess.com username history is invalid. New searches will still work.' }
    }
    return {
      usernames: parsed
        .filter((username): username is string => typeof username === 'string')
        .map((username) => username.trim())
        .filter(Boolean)
        .slice(0, MAX_USERNAME_HISTORY),
      error: '',
    }
  } catch {
    return { usernames: [], error: 'Saved Chess.com username history could not be read. New searches will still work.' }
  }
}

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
  const [initialUsernameHistory] = useState(getUsernameHistory)
  const [initialGamesCache] = useState(() => readGamesCache())
  const [initialCachedResult] = useState(() => {
    const { cache } = initialGamesCache
    return cache.entries.find((entry) =>
      entry.username.toLowerCase() === cache.lastUsername.toLowerCase(),
    ) ?? null
  })
  const [username, setUsername] = useState(initialCachedResult?.result.username ?? '')
  const [usernameHistory, setUsernameHistory] = useState(initialUsernameHistory.usernames)
  const [cachedGames, setCachedGames] = useState(initialGamesCache.cache.entries)
  const [result, setResult] = useState<ChessComPlayerGames | null>(initialCachedResult?.result ?? null)
  const [cachedAt, setCachedAt] = useState<number | null>(initialCachedResult?.cachedAt ?? null)
  const [cacheStored, setCacheStored] = useState(Boolean(initialCachedResult))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(
    [initialUsernameHistory.error, initialGamesCache.error].filter(Boolean).join(' '),
  )
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [resultFilter, setResultFilter] = useState<'all' | 'win' | 'draw' | 'loss'>('all')
  const [timeFilter, setTimeFilter] = useState<'all' | 'bullet' | 'blitz' | 'rapid' | 'daily'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'opened' | 'not-opened'>('all')
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortControllerRef.current?.abort(), [])

  useEffect(() => {
    onUsernameChange(username)
  }, [onUsernameChange, username])

  function rememberUsername(value: string): string {
    const searchedUsername = value.trim().replace(/^@/, '')
    if (!searchedUsername) return ''

    const nextHistory = [
      searchedUsername,
      ...usernameHistory.filter((item) => item.toLowerCase() !== searchedUsername.toLowerCase()),
    ].slice(0, MAX_USERNAME_HISTORY)
    setUsernameHistory(nextHistory)
    try {
      window.localStorage.setItem(USERNAME_HISTORY_KEY, JSON.stringify(nextHistory))
      return ''
    } catch {
      return 'Could not save Chess.com username history in this browser.'
    }
  }

  async function loadPlayerGames(input: string, forceRefresh = false, historyWarning = '') {
    const searchedUsername = input.trim().replace(/^@/, '')
    if (!searchedUsername) return

    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    const cachedEntry = cachedGames.find((entry) =>
      entry.username.toLowerCase() === searchedUsername.toLowerCase(),
    )
    if (cachedEntry && !forceRefresh) {
      const nextEntries = [
        cachedEntry,
        ...cachedGames.filter((entry) => entry.username !== cachedEntry.username),
      ]
      const cacheWarning = saveGamesCache({ lastUsername: cachedEntry.username, entries: nextEntries })
      setCachedGames(nextEntries)
      setResult(cachedEntry.result)
      setUsername(cachedEntry.result.username)
      setCachedAt(cachedEntry.cachedAt)
      setCacheStored(!cacheWarning)
      setError([historyWarning, cacheWarning].filter(Boolean).join(' '))
      setLoading(false)
      return
    }

    const controller = new AbortController()
    abortControllerRef.current = controller
    setLoading(true)
    setError(historyWarning)
    if (cachedEntry) {
      setResult(cachedEntry.result)
      setCachedAt(cachedEntry.cachedAt)
      setCacheStored(true)
    } else if (result?.username.toLowerCase() !== searchedUsername.toLowerCase()) {
      setResult(null)
      setCachedAt(null)
      setCacheStored(false)
    }

    try {
      const playerGames = await fetchChessComPlayerGames(searchedUsername, controller.signal)
      const nextEntry: CachedPlayerGames = {
        username: playerGames.username.toLowerCase(),
        cachedAt: Date.now(),
        result: playerGames,
      }
      const nextEntries = [
        nextEntry,
        ...cachedGames.filter((entry) => entry.username !== nextEntry.username),
      ].slice(0, MAX_CACHED_PLAYERS)
      const cacheWarning = saveGamesCache({ lastUsername: nextEntry.username, entries: nextEntries })
      setCachedGames(nextEntries)
      setResult(playerGames)
      setUsername(playerGames.username)
      setCachedAt(nextEntry.cachedAt)
      setCacheStored(!cacheWarning)
      setError([historyWarning, cacheWarning].filter(Boolean).join(' '))
    } catch (cause) {
      if (controller.signal.aborted) return
      const requestError = cause instanceof Error
        ? cause.message
        : 'Could not load public Chess.com games. Check your connection and try again.'
      setError([historyWarning, requestError].filter(Boolean).join(' '))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const historyWarning = rememberUsername(username)
    void loadPlayerGames(username, false, historyWarning)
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
          <span className="section-label">CHESS.COM</span>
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
          list="chesscom-username-history"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="Enter Chess.com username"
          autoComplete="off"
          maxLength={64}
          required
        />
        <datalist id="chesscom-username-history">
          {usernameHistory.map((item) => <option value={item} key={item} />)}
        </datalist>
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
              {cacheStored && (
                <span title={cachedAt ? `Saved ${new Date(cachedAt).toLocaleString()}` : 'Saved on this device'}>
                  Cached
                </span>
              )}
              <button
                type="button"
                className="chesscom-filter-toggle"
                onClick={() => void loadPlayerGames(username, true)}
                disabled={loading}
                aria-label="Refresh Chess.com games"
              >
                {loading ? 'Updating…' : 'Refresh'}
              </button>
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
