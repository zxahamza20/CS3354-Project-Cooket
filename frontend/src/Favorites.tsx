import { useEffect, useState } from "react";
import FavoritesBackupControls from "./FavoritesBackupControls";
import { loadFavorites, saveFavorite } from "./favoritesApi";
import RecipeCard from "./RecipeCard";
import type { Recipe } from "./RecipeCard";
import type { MeasurementSystem } from "./measurements";

export function FavoriteButton({ recipe, userId }: { recipe: Recipe; userId: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "alreadySaved" | "error">("idle");
  const complete = state === "saved" || state === "alreadySaved";

  async function save() {
    setState("saving");
    try {
      const alreadySaved = await saveFavorite(userId, recipe);
      setState(alreadySaved ? "alreadySaved" : "saved");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="text-right">
      <p role="status" className="text-xs text-muted">
        {state === "alreadySaved" && "Already in favorites."}
        {state === "error" && "Could not save this recipe. Try again."}
      </p>
      <button
        type="button"
        onClick={save}
        disabled={complete || state === "saving"}
        className="inline-flex items-center gap-1.5 rounded-[9px] border border-line px-3 py-2 text-xs font-semibold text-forest enabled:hover:bg-[#eaf0df] disabled:opacity-60"
      >
        <span aria-hidden="true">★</span>
        <span aria-live="polite">{complete ? "Favorited" : state === "saving" ? "Saving…" : "Favorite"}</span>
      </button>
    </div>
  );
}

interface FavoritesProps {
  userId: string;
  measurementSystem: MeasurementSystem;
}

export default function Favorites({ userId, measurementSystem }: FavoritesProps) {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const results = await loadFavorites(userId, controller.signal);
        if (!controller.signal.aborted) setRecipes(results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(error instanceof Error ? error.message : "Could not load your favorites.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [userId, attempt]);

  function retry() {
    setError("");
    setAttempt((value) => value + 1);
  }

  return (
    <section className="mx-auto max-w-6xl py-11" aria-labelledby="favorites-title">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <h1 id="favorites-title" className="font-display text-[32px]">Favorite recipes</h1>
        <FavoritesBackupControls userId={userId} onRestore={retry} />
      </div>
      {error ? (
        <div className="text-sm">
          <p role="alert">{error}</p>
          <button type="button" onClick={retry} className="mt-3 font-semibold underline">
            Try again
          </button>
        </div>
      ) : recipes === null ? (
        <p role="status" className="text-sm text-muted">Loading favorites…</p>
      ) : recipes.length === 0 ? (
        <p className="text-sm text-muted">Recipes you save from search will appear here.</p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {recipes.map((recipe) => (
            <RecipeCard key={recipe.url} recipe={recipe} measurementSystem={measurementSystem} />
          ))}
        </div>
      )}
    </section>
  );
}
