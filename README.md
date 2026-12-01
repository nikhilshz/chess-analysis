# NIKCHESS

NIKCHESS is a browser-based chess analysis app. Paste a PGN to review a game, or open free analysis to explore a position. Stockfish runs locally in the browser through WebAssembly; no hosted engine, model, API key, or analysis server is required.

## Project layout

- `src/app/` — app-level state and navigation.
- `src/components/` — shared application UI.
- `src/features/analysis/` — move scoring and local review persistence.
- `src/features/account/` — optional GitHub sign-in and Supabase review sync.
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
- `supabase/migrations/` — SQL schema and row-level access policies for review sync.

## Run locally

```sh
npm install
npm run dev
```

Use `npm run build` to type-check and create a production build, and `npm run lint` to lint the source.

Move rankings and evaluations come from Stockfish. Position explanations are generated from legal moves and board facts, highlighting ideas such as checks, captures, forks, pins, pawn breaks, development, and central control. Attack-and-defence counts are clues rather than proof that a piece can be won. Engine analysis always runs in the browser. Guests' saved game reviews stay in browser storage. If a user signs in with GitHub and opts into sync, the starting position, move sequence, and evaluations for completed reviews are stored in that user's Supabase account; player names, PGN headers, and comments are not synced.

## Optional accounts and review sync

Guest use does not require an account or a backend. GitHub sign-in is optional and is only needed to sync saved reviews across devices; users need a GitHub account to use it. The first time a user signs in, NIKCHESS explains what review data is uploaded and asks whether to merge local reviews with that account. For duplicate games, the higher-depth review wins; equal-depth reviews use the newest save.

To enable cloud sync:

1. Create a Supabase project.
2. In **Project Settings → API**, copy the project URL and the publishable key (or legacy anon key). Add them to a local `.env` file using `.env.example` as a template. Never use a `service_role` key in this frontend.
3. In the Supabase **SQL Editor**, run [`supabase/migrations/20261201000000_game_reviews.sql`](./supabase/migrations/20261201000000_game_reviews.sql) to create the private, row-level-secured review table.
4. Create a GitHub OAuth App under **GitHub Settings → Developer settings → OAuth Apps**. Set its homepage URL to your app URL and its authorization callback URL to the Supabase callback URL shown under **Authentication → Providers → GitHub**. In Supabase, enable GitHub and enter the OAuth App's client ID and client secret.
5. In **Authentication → URL Configuration**, set the deployed app as the Site URL and add local (`http://localhost:5173`) and deployed app URLs as allowed redirect URLs.
6. Restart the local dev server after setting `.env`. For Vercel, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as project environment variables, then redeploy.

If the Supabase settings are absent, sign-in is unavailable and guest analysis continues to work normally. The app uses Supabase row-level security so a signed-in user can only read and change their own review rows. As project owner, manage users under **Authentication → Users** and inspect review rows under **Table Editor → game_reviews**.

## Deploy to Vercel

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the GitHub repository.
3. Keep the detected Vite settings: build command `npm run build`, output directory `dist`, and install command `npm install`.
4. Choose **Deploy**. For guest-only use, no environment variables or backend services are required. Add the two Supabase variables above only if you want to enable accounts and cross-device review sync.

The deployed site serves the app and Stockfish assets as static files. Analysis runs in each visitor's browser, so engine speed depends on their device. Guest browser storage is local to each visitor and is not shared between visitors or devices; opted-in accounts sync saved reviews through Supabase.
