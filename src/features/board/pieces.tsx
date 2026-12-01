import { resolvePieceImageSrc, type PieceRenderer } from 'chessiro-canvas'

export const REFERENCE_STYLE_PIECES: PieceRenderer = Object.fromEntries(
  (['P', 'N', 'B', 'R', 'Q', 'K'] as const).map((role) => {
    const piece = `b${role}`
    const source = resolvePieceImageSrc(piece)
    const svg = decodeURIComponent(source.slice(source.indexOf(',') + 1))
      .replaceAll('fill:#000000', 'fill:#707579')
      .replaceAll('stroke:#000000', 'stroke:#292d30')
    const imageSource = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`

    return [piece, () => <img src={imageSource} alt={piece} draggable={false} />]
  }),
)
