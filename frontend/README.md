# Cooket frontend

The recipe search interface uses React, TypeScript, Vite, and Tailwind CSS v4. It keeps the cream and green theme defined in `src/index.css`.

## Run locally

Start the backend in a separate terminal using the [main setup instructions](../README.md#run-locally). Then, from the repository folder:

```sh
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. Keep the frontend and backend running while searching. Use the Supabase publishable settings from the main setup instructions for Google sign-in.

## Source files

| File | Purpose |
| --- | --- |
| `src/App.tsx` | Header, search form, API requests, and result states. |
| `src/RecipeCard.tsx` | Recipe type and result cards with ingredients, instructions, and source links. |
| `src/main.tsx` | React entry point. |
| `src/index.css` | Tailwind import, theme colors, fonts, and shared styles. |
| `src/vite-env.d.ts` | Vite type declarations, including CSS imports. |
| `vite.config.ts` | React and Tailwind plugins, development port, and API proxy. |

## Search flow

1. Enter ingredients separated by commas or choose an example.
2. Choose Flexible mode to allow extra ingredients, or Strict mode to use the listed ingredients plus water, oil, salt, and pepper.
3. Optionally enter flavor, food type, and texture preferences.
4. Choose Best match or Most popular, then select Search recipes to open the results page.
5. Expand Recipe details to read ingredients and instructions, or follow the original recipe link.

The page displays loading, no-results, and error messages. Sign in with Google before searching.

## Backend connection

The frontend calls `GET /api/webscrape` with `ingredients`, `mode`, `sort`, and any optional `flavor`, `foodtype`, and `texture` values. It displays the ranked recipes and available preference results. [Scraper API format](../docs/Scraper%20Docs/Scraper.md)

During development, Vite forwards `/api` and `/health` requests to http://localhost:3000. If the backend port changes, update the proxy in `vite.config.ts`.

The match score shows the percentage of the user's ingredients used in a recipe. Cards list additional ingredients separately. When enabled, Nemotron evaluates flavor, food type, and texture preferences against existing recipes.

## Recipe units

The Recipe units selector applies to search results and favorites. Original shows the source ingredient lines. Metric and US customary convert supported mass and volume amounts within the same dimension. Unqualified cups, spoons, and other customary volume units use U.S. measures. Converted amounts are rounded to four significant digits. Choose Original for source measurements. [NIST conversion factors](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9)

Counts, package sizes, compound amounts, and explicitly regional or ambiguous measures appear as written. The selector applies to displayed ingredient quantities. Saved recipes keep their source quantities and instructions. You can type measured ingredients such as `500 g chicken, 1 cup rice`. Search compares ingredient names.

## Favorites backups

Open Favorites while signed in and choose Export favorites to download a `cooket-favorites.json` backup with the original recipe details. Choose Import favorites to add recipes from a Cooket backup of up to 10 MiB to the signed-in account. Cooket validates the file before saving and keeps the existing favorite for any matching recipe URL. If saving stops partway through, import the same file again to add the remaining recipes.

## Commands

Run these inside `frontend/`:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server at http://localhost:5173. |
| `npm run build` | Check TypeScript and create the production files in `dist/`. |
| `npm test` | Run the measurement conversion and favorites backup tests. |
| `npm run preview` | Preview the production build locally after building. |

To test search with the production build, start Express after building. It serves both the frontend and API on the same origin. Follow the [production setup](../README.md#run-the-production-build) for hosting and OAuth configuration.

## Checking changes

Run `npm run build`, then check the page in the browser. With the backend running and a valid Tavily key configured, submit a real ingredient search to verify the full integration. Frontend checks using simulated API responses do not verify live scraping.
