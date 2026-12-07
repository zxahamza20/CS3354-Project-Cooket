# Cooket

Cooket finds recipes using the ingredients you enter. The React frontend sends searches to the Express backend, which searches recipe sites, extracts recipe details, and uses an NVIDIA Nemotron AI agent to plan searches and filter results by your preferences.

## Project folders

- `frontend/`: React, TypeScript, Vite, and Tailwind CSS interface.
- `backend/`: Express API, web scraper (`backend/scraper/`), Nemotron AI agent (`backend/ai/`), recipe catalog (`backend/catalog/`), search pipeline (`backend/search/`), Supabase recipe storage (`backend/db/`), and tests (`backend/test/`).
- `docs/`: project documents and scraper documentation.
- `spikes/`: architecture spike artifacts.

## Requirements

- Node.js 22.9 or newer and npm.
- A Tavily API key.
- An NVIDIA API key from build.nvidia.com, for the AI agent. Optional: without it, searches still work without AI ranking.
- Optional: the team's Supabase project URL and secret key, for storing scraped recipes.
- Playwright Chromium, installed using the command below.

## Run locally

Run all commands from the repository folder, `CS3354-Project-Cooket`. Install dependencies inside `backend` and `frontend`, rather than the repository root.

### Terminal 1: backend

```sh
cd backend
npm install
npx playwright install chromium
```

Create `backend/.env.local` with your own key:

```env
TAVILY_API_KEY=your-key-here
NVIDIA_API_KEY=nvapi-your-key-here
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SECRET_KEY=sb_secret_your_key_here
```

The Supabase lines are optional. Without them the backend still runs, but every search scrapes live and nothing is stored. Ask the database owner for the values; see [database documentation](docs/Database.md).

Keep this file local and do not commit it. The frontend does not need the keys. If both `.env.local` and `.env` exist, values in `.env` take precedence.

Optionally fill the recipe catalog first, so searches are answered quickly instead of scraping live (about 5 minutes):

```sh
npm run seed
```

Start the backend:

```sh
npm start
```

Run the backend tests (no keys needed) with `npm test`.

The backend runs at http://localhost:3000. You can check it at http://localhost:3000/health.

### Terminal 2: frontend

From the repository folder in a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** and keep both terminals running. Dependency and Chromium installation are only needed during setup or when dependencies change. Press Ctrl+C in each terminal to stop the servers.

## Frontend features

- Comma-separated ingredient input and example ingredient lists.
- Flexible and strict search modes.
- Optional flavor, food type, and texture preferences, which the AI agent uses to filter and rank results.
- Sort by best match or by popularity (the source site's ratings).
- Recipe results with ingredient match scores, the AI's preference fit and reason, measurements, extra ingredients needed, instructions, and source links.
- Loading, empty-result, and error messages.
- Responsive cream and green interface.

Searching requires signing in with Google (Supabase Auth).

## Frontend build

```sh
cd frontend
npm run build
```

This checks TypeScript and builds the frontend into `frontend/dist/`.

See [frontend instructions](frontend/README.md) for source files and API integration, [scraper documentation](docs/Scraper%20Docs/Scraper.md) for backend setup, the AI agent and the API format, and [database documentation](docs/Database.md) for recipe storage.
