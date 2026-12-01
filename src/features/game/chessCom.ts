export type ChessComPlayer = {
  username: string
  rating?: number
  result: string
}

export type ChessComGame = {
  url: string
  pgn: string
  end_time: number
  time_class: string
  time_control: string
  rules?: string
  eco?: string
  white: ChessComPlayer
  black: ChessComPlayer
}

export type ChessComProfile = {
  username: string
  name?: string
  title?: string
  avatar?: string
  url: string
  joined?: number
  followers?: number
}

type RatingStats = {
  last?: { rating: number }
  record?: { win: number; loss: number; draw: number }
}

export type ChessComStats = Partial<Record<'chess_bullet' | 'chess_blitz' | 'chess_rapid' | 'chess_daily', RatingStats>>

type ArchiveList = { archives: string[] }
type ArchiveGames = { games: ChessComGame[] }

export type ChessComPlayerGames = {
  profile: ChessComProfile
  stats: ChessComStats | null
  username: string
  games: ChessComGame[]
}

export class ChessComApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ChessComApiError'
    this.status = status
  }
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  })

  if (!response.ok) {
    const message = response.status === 404
      ? 'Chess.com could not find that player or public game archive.'
      : response.status === 429
        ? 'Chess.com is receiving too many requests. Please wait a moment and try again.'
        : `Chess.com returned an error (${response.status}). Please try again later.`
    throw new ChessComApiError(message, response.status)
  }

  return response.json() as Promise<T>
}

export async function fetchChessComPlayerGames(
  input: string,
  signal: AbortSignal,
): Promise<ChessComPlayerGames> {
  const username = input.trim().replace(/^@/, '')
  if (!username) throw new Error('Enter a Chess.com username.')

  const playerPath = encodeURIComponent(username.toLowerCase())
  const baseUrl = `https://api.chess.com/pub/player/${playerPath}`
  const profile = await fetchJson<ChessComProfile>(baseUrl, signal)

  let stats: ChessComStats | null
  try {
    stats = await fetchJson<ChessComStats>(`${baseUrl}/stats`, signal)
  } catch (cause) {
    if (cause instanceof ChessComApiError && cause.status === 404) {
      stats = null
    } else {
      throw cause
    }
  }

  const archiveList = await fetchJson<ArchiveList>(`${baseUrl}/games/archives`, signal)
  if (!archiveList.archives.length) {
    return { profile, stats, username: profile.username, games: [] }
  }

  const games: ChessComGame[] = []
  for (const archiveUrl of archiveList.archives.slice(-6).reverse()) {
    const archive = await fetchJson<ArchiveGames>(archiveUrl, signal)
    games.push(...archive.games.filter((game) =>
      game.pgn && (!game.rules || game.rules === 'chess'),
    ))
    if (games.length >= 30) break
  }

  return {
    profile,
    stats,
    username: profile.username,
    games: games
      .sort((left, right) => right.end_time - left.end_time)
      .slice(0, 30),
  }
}
