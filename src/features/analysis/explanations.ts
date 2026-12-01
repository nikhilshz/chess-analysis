import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'

type BoardPiece = {
  color: Color
  type: PieceSymbol
  square: Square
}

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
}

const CENTER_SQUARES = ['d4', 'e4', 'd5', 'e5'] as const
const FILES = 'abcdefgh'
const RAY_DIRECTIONS = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
  [-1, -1], [-1, 1], [1, -1], [1, 1],
] as const

function colorName(color: Color): string {
  return color === 'w' ? 'White' : 'Black'
}

function describePiece(piece: Pick<BoardPiece, 'color' | 'type'>): string {
  return `${colorName(piece.color)} ${PIECE_NAMES[piece.type]}`
}

function describePieceOnSquare(piece: BoardPiece): string {
  return `${describePiece(piece)} on ${piece.square}`
}

function getPieces(chess: Chess): BoardPiece[] {
  return chess.board().flatMap((rank) => rank.flatMap((piece) => piece ? [piece] : []))
}

function countCenterControl(chess: Chess, color: Color): number {
  return CENTER_SQUARES.filter((square) => chess.attackers(square, color).length > 0).length
}

function firstPieceOnRay(
  pieces: Map<Square, BoardPiece>,
  from: Square,
  fileStep: number,
  rankStep: number,
): BoardPiece | undefined {
  let file = FILES.indexOf(from[0])
  let rank = Number(from[1]) - 1

  for (let distance = 1; distance < 8; distance += 1) {
    file += fileStep
    rank += rankStep
    if (file < 0 || file >= 8 || rank < 0 || rank >= 8) return undefined

    const square = `${FILES[file]}${rank + 1}` as Square
    const piece = pieces.get(square)
    if (piece) return piece
  }
}

function isMatchingSlider(piece: BoardPiece, fileStep: number, rankStep: number): boolean {
  if (piece.type === 'q') return true
  return fileStep !== 0 && rankStep !== 0 ? piece.type === 'b' : piece.type === 'r'
}

function findDirectPin(chess: Chess, movedSquare: Square, mover: Color, opponent: Color) {
  const pieces = getPieces(chess)
  const piecesBySquare = new Map(pieces.map((piece) => [piece.square, piece]))

  for (const pinned of pieces) {
    if (pinned.color !== opponent || pinned.type === 'k') continue

    for (const [fileStep, rankStep] of RAY_DIRECTIONS) {
      const slider = firstPieceOnRay(piecesBySquare, pinned.square, fileStep, rankStep)
      const target = firstPieceOnRay(piecesBySquare, pinned.square, -fileStep, -rankStep)
      if (
        slider?.square === movedSquare
        && slider.color === mover
        && isMatchingSlider(slider, fileStep, rankStep)
        && target?.color === opponent
        && (target.type === 'k' || target.type === 'q')
      ) {
        return { pinned, target }
      }
    }
  }
}

export function describeStrategicMove(fen: string, uci: string): string {
  const chess = new Chess(fen)
  const move = chess.moves({ verbose: true }).find((candidate) => candidate.lan === uci)
  if (!move) return 'The move could not be described from this position.'

  const mover = move.color
  const opponent: Color = mover === 'w' ? 'b' : 'w'
  const moverName = colorName(mover)
  const san = mover === 'b' ? `...${move.san}` : move.san
  const movingPiece = chess.get(move.from)
  const wasInCheck = chess.isCheck()
  const centerBefore = countCenterControl(chess, mover)
  const piecesBefore = getPieces(chess)
  const pressureBefore = new Map(
    piecesBefore.filter((piece) => piece.color === opponent && piece.type !== 'k')
      .map((piece) => [piece.square, chess.attackers(piece.square, mover).length]),
  )

  const appliedMove = chess.move(move)
  const piecesAfter = getPieces(chess)
  const attackedPieces = piecesAfter
    .filter((piece) => piece.color === opponent && piece.type !== 'k')
    .filter((piece) => chess.attackers(piece.square, mover).includes(appliedMove.to))
    .sort((first, second) => PIECE_VALUES[second.type] - PIECE_VALUES[first.type])
  const valuableForkTargets = attackedPieces.filter((piece) => piece.type === 'q' || piece.type === 'r')
  const createsFork = valuableForkTargets.length > 0
    && (attackedPieces.length > 1 || (appliedMove.san.includes('+') && attackedPieces.length > 0))
  const pin = findDirectPin(chess, appliedMove.to, mover, opponent)
  const pawnBreakTarget = movingPiece?.type === 'p' && !appliedMove.captured
    ? piecesAfter.find((piece) =>
      piece.color === opponent
      && piece.type === 'p'
      && chess.attackers(piece.square, mover).includes(appliedMove.to),
    )
    : undefined
  const details: string[] = []

  if (appliedMove.san.includes('#')) {
    details.push(`${moverName}'s ${san} delivers checkmate.`)
  } else if (createsFork) {
    const targets = valuableForkTargets.slice(0, 2).map(describePieceOnSquare)
    if (appliedMove.san.includes('+')) {
      details.push(`${moverName}'s ${san} checks the king while also attacking ${targets[0]}.`)
    } else {
      details.push(`${moverName}'s ${san} creates a double attack on ${targets.join(' and ')}.`)
    }
  } else if (pin) {
    details.push(
      `${moverName}'s ${san} pins ${describePieceOnSquare(pin.pinned)} to ${describePieceOnSquare(pin.target)}; moving it would expose the more valuable piece.`,
    )
  } else if (pawnBreakTarget) {
    const contestsCenter = CENTER_SQUARES.includes(appliedMove.to as typeof CENTER_SQUARES[number])
      || CENTER_SQUARES.includes(pawnBreakTarget.square as typeof CENTER_SQUARES[number])
    details.push(
      `${moverName}'s ${san} directly challenges ${describePieceOnSquare(pawnBreakTarget)}${contestsCenter ? ' and contests the centre' : ''}.`,
    )
  } else if (appliedMove.san === 'O-O' || appliedMove.san === 'O-O-O') {
    details.push(`${moverName} castles, moving the king toward the flank and bringing a rook into play.`)
  } else if (movingPiece?.type === 'n' || movingPiece?.type === 'b') {
    const beganAtHome = movingPiece.type === 'n'
      ? (mover === 'w' ? ['b1', 'g1'] : ['b8', 'g8']).includes(appliedMove.from)
      : (mover === 'w' ? ['c1', 'f1'] : ['c8', 'f8']).includes(appliedMove.from)
    const influencesCenter = CENTER_SQUARES.some((square) =>
      chess.attackers(square, mover).includes(appliedMove.to),
    )
    details.push(beganAtHome
      ? `${moverName}'s ${san} develops the ${PIECE_NAMES[movingPiece.type]} from its starting square${influencesCenter ? ', bringing it into the fight for the centre' : ''}.`
      : `${moverName}'s ${san} repositions the ${PIECE_NAMES[movingPiece.type]} to ${appliedMove.to}${influencesCenter ? ', where it influences central squares' : ''}.`)
  } else if (movingPiece?.type === 'p' && CENTER_SQUARES.includes(appliedMove.to as typeof CENTER_SQUARES[number])) {
    details.push(`${moverName}'s ${san} claims ${appliedMove.to} in the centre and contests key central squares.`)
  } else if (movingPiece?.type === 'r') {
    const pawnsOnFile = piecesAfter.some((piece) => piece.type === 'p' && piece.square[0] === appliedMove.to[0])
    const opposingPawnsOnFile = piecesAfter.some((piece) =>
      piece.type === 'p' && piece.color === opponent && piece.square[0] === appliedMove.to[0],
    )
    if (!pawnsOnFile) details.push(`${moverName}'s rook takes the open ${appliedMove.to[0]}-file.`)
    else if (!opposingPawnsOnFile) details.push(`${moverName}'s rook takes a file with no opposing pawns.`)
  }

  if (wasInCheck && !appliedMove.san.includes('#')) {
    details.push(`${moverName} answers the check and removes the immediate threat to its king.`)
  }
  if (appliedMove.san.includes('+') && !appliedMove.san.includes('#') && !createsFork) {
    details.push(`${moverName}'s ${san} gives check, forcing a response.`)
  }
  if (appliedMove.captured) {
    details.push(`${moverName}'s ${san} captures the opposing ${PIECE_NAMES[appliedMove.captured]}.`)
  }
  if (appliedMove.promotion) {
    details.push(`The pawn promotes to a ${PIECE_NAMES[appliedMove.promotion]}.`)
  }

  const newlyUnderAttack = piecesAfter
    .filter((piece) => piece.color === opponent && piece.type !== 'k')
    .filter((piece) => chess.attackers(piece.square, mover).length > (pressureBefore.get(piece.square) ?? 0))
    .filter((piece) => chess.attackers(piece.square, mover).length > chess.attackers(piece.square, opponent).length)
    .find((piece) => !attackedPieces.includes(piece))
  if (newlyUnderAttack) {
    const attackers = chess.attackers(newlyUnderAttack.square, mover).length
    const defenders = chess.attackers(newlyUnderAttack.square, opponent).length
    details.push(
      `${describePieceOnSquare(newlyUnderAttack)} is newly under attack (${attackers} attackers versus ${defenders} defenders), so it needs attention.`,
    )
  }

  const centerAfter = countCenterControl(chess, mover)
  if (
    centerAfter > centerBefore
    && !details.some((detail) => detail.toLowerCase().includes('centre') || detail.toLowerCase().includes('center'))
  ) {
    details.push(`${moverName} increases control of the central squares.`)
  }

  return details.slice(0, 3).join(' ')
    || `${moverName}'s ${san} improves the position by moving the ${PIECE_NAMES[movingPiece?.type ?? 'p']} to ${appliedMove.to}.`
}

export function getPositionTactics(fen: string) {
  const chess = new Chess(fen)
  const sideToMove = chess.turn()
  const vulnerableColor: Color = sideToMove === 'w' ? 'b' : 'w'
  const weaknesses = getPieces(chess)
    .filter((piece) => piece.color === vulnerableColor && piece.type !== 'k')
    .map((piece) => ({
      piece,
      attackers: chess.attackers(piece.square, sideToMove).length,
      defenders: chess.attackers(piece.square, piece.color).length,
    }))
    .filter(({ attackers, defenders }) => attackers > defenders)
    .sort((first, second) => PIECE_VALUES[second.piece.type] - PIECE_VALUES[first.piece.type])
  const weakness = weaknesses[0]
    ? `${describePiece(weaknesses[0].piece)} on ${weaknesses[0].piece.square} (${weaknesses[0].attackers} attackers, ${weaknesses[0].defenders} defenders)`
    : undefined
  const checks = chess.moves({ verbose: true })
    .filter((move) => move.san.includes('+') || move.san.includes('#'))
    .slice(0, 2)
    .map((move) => move.san)

  return { sideToMove, inCheck: chess.isCheck(), checks, weakness }
}
