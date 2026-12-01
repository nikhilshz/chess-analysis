# NIKCHESS

NIKCHESS is a local chess analysis app. It uses Stockfish in the browser to review PGNs, explore positions, and study opening lines.

## Project layout

- `src/app/` — app-level state and navigation.
- `src/components/` — shared application UI.
- `src/features/analysis/` — move scoring and local review persistence.
- `src/features/board/` — board rendering and piece presentation.
- `src/features/chess/` — chess game types and PGN utilities.
- `src/features/engine/` — Stockfish worker integration and search-depth settings.
- `src/features/game/` — PGN import UI.
- `src/features/home/` — landing page and mode selection.
- `src/features/openings/` — opening catalog parsing, browsing, and study UI.
- `src/features/review/` — engine, move list, accuracy, and local chat panels.
- `src/styles/` — global and app stylesheets.
- `public/engines/` — local Stockfish files and license.
- `public/openings/` — local Lichess opening catalog and license.

## Development

```sh
npm install
npm run dev
```

Use `npm run build` to type-check and create a production build, and `npm run lint` to lint the source.

PGNs and saved game reviews stay in the browser. The app does not send game data to a hosted analysis or chat service.
