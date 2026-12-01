# NIKCHESS

NIKCHESS is a browser-based chess analysis app. Paste a PGN to review a game, or open free analysis to explore a position. Stockfish runs locally in the browser through WebAssembly; no hosted engine, model, API key, or analysis server is required.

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
- `src/features/review/` — engine, move list, and accuracy panels.
- `src/styles/` — global and app stylesheets.
- `public/engines/` — local Stockfish files and license.
- `public/openings/` — local opening catalog and license.

## Run locally

```sh
npm install
npm run dev
```

Use `npm run build` to type-check and create a production build, and `npm run lint` to lint the source.

Move rankings and evaluations come from Stockfish. Position explanations are generated from legal moves and board facts, highlighting ideas such as checks, captures, forks, pins, pawn breaks, development, and central control. Attack-and-defence counts are clues rather than proof that a piece can be won. The app does not send game data to a hosted analysis or chat service. PGNs and saved game reviews stay in the browser.

## Deploy to Vercel

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the GitHub repository.
3. Keep the detected Vite settings: build command `npm run build`, output directory `dist`, and install command `npm install`.
4. Choose **Deploy**. No environment variables or backend services are required.

The deployed site serves the app and Stockfish assets as static files. Analysis runs in each visitor's browser, so engine speed depends on their device. Browser storage is local to each visitor and is not shared between visitors or devices.
