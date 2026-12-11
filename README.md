# Cooket

Cooket finds existing recipes using the ingredients you enter. The Express API searches a recipe catalog, scrapes recipe sources as needed, and can use NVIDIA Nemotron to rank results against your preferences.

## Project folders

- `frontend/`: React, TypeScript, Vite, and Tailwind CSS interface.
- `backend/`: Express API, web scraper, Nemotron integration, and Supabase recipe and favorites storage.
- `docs/`: project documents and scraper documentation.
- `spikes/`: architecture spike artifacts.

## Requirements

- Node.js 22.9 or newer and npm.
- A Tavily API key.
- An optional NVIDIA API key for preference ranking and catalog embeddings.
- The team's Supabase project URL, publishable key, and backend secret key for Google sign-in and recipe storage.
- Playwright Chromium, installed using the command below.

## Run locally

Run all commands from the repository folder, `CS3354-Project-Cooket`. Install dependencies inside `backend` and `frontend`, rather than the repository root.

### Terminal 1: backend

```sh
cd backend
npm ci
npx playwright install chromium
```

Copy `backend/env.example` to `backend/.env.local`, then fill in the team keys (ask the database owner privately — never commit them):

```env
TAVILY_API_KEY=your-key-here
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SECRET_KEY=sb_secret_your_key_here
# Optional
NVIDIA_API_KEY=
```

The Supabase settings are required for signed-in searches. See the [database documentation](docs/Database.md) for table setup, catalog seeding, and the demo fixtures.

Keep `.env.local` local and do not commit it. If both `.env.local` and `.env` exist, values in `.env` take precedence.

Start the backend:

```sh
npm start
```

The backend runs at http://localhost:3000. You can check it at http://localhost:3000/health.

### Terminal 2: frontend

Copy `frontend/env.example` to `frontend/.env.local` and use the same Supabase project (publishable key only):

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
```

From the repository folder in a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173** and keep both terminals running. Dependency and Chromium installation are only needed during setup or when dependencies change. Press Ctrl+C in each terminal to stop the servers.

## Frontend features

- Comma-separated ingredient input and example ingredient lists.
- Flexible and strict search modes.
- Optional flavor, food type, and texture preferences.
- Sort by best match or source-site popularity when ratings are available.
- A dedicated results page with ingredient match scores, recipe details, and recipe-unit selection.
- Favorites with JSON import and export. Apply `backend/db/favorites.sql` to the Supabase project first.
- Loading, empty-result, and error messages.
- Responsive cream and green interface.

Recipe search requires Google sign-in through Supabase.

## Frontend build

```sh
cd frontend
npm run build
```

This checks TypeScript and builds the frontend into `frontend/dist/`.

## Run the production build

On the Node host, run these commands from the repository root:

```sh
npm ci --prefix frontend --include=dev
npm run build --prefix frontend
npm ci --prefix backend
cd backend
npx playwright install --with-deps chromium
npm start
```

Set the frontend variables before building, and set the backend variables before starting Express. Configure the host's HTTPS URL in Supabase Auth's redirect allow list for Google sign-in. Express serves the built site at `/` and `/recipes`, with the API on the same origin. The host can set `PORT`. Check `/health`, then sign in through the hosted site and submit a recipe search.

See the [frontend instructions](frontend/README.md), [scraper documentation](docs/Scraper%20Docs/Scraper.md), and [database documentation](docs/Database.md) for setup and implementation details.
