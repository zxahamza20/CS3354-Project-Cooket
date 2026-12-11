import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import type { Session } from "@supabase/supabase-js";

import Favorites, { FavoriteButton } from "./Favorites";
import { searchIngredientNames } from "./measurements";
import type { MeasurementSystem } from "./measurements";
import RecipeCard from "./RecipeCard";
import type { Recipe } from "./RecipeCard";
import { supabase } from "./supabase";

type SearchState = "idle" | "loading" | "success" | "error";

const initialMessage = "";
const measurementStorageKey = "cooket-measurement-system";

function readMeasurementSystem(): MeasurementSystem {
  try {
    const saved = localStorage.getItem(measurementStorageKey);
    if (saved === "metric" || saved === "us") return saved;
  } catch {
    // The preference still works for the current page when storage is unavailable.
  }
  return "original";
}

export default function App() {

  const [ingredients, setIngredients] = useState("");

  const [recipes, setRecipes] = useState<Recipe[]>([]);

  const [state, setState] = useState<SearchState>("idle");

  const [message, setMessage] = useState(initialMessage);
  const [measurementSystem, setMeasurementSystem] = useState(readMeasurementSystem);

  const ingredientInput = useRef<HTMLTextAreaElement>(null);

  const searching = state === "loading";

  const [session, setSession] = useState<Session | null>(null);
  const [favoritesUserId, setFavoritesUserId] = useState<string | null>(null);
  const userId = session?.user.id;
  const showingFavorites = !!userId && favoritesUserId === userId;

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => setSession(data.session));

    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  async function signIn() {
    if (!supabase) {
      setMessage("Sign-in is not available right now.");
      return;
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });

    if (error) setMessage("Could not start sign-in. Please try again.");
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setFavoritesUserId(null);
    setRecipes([]);
    setState("idle");
    setMessage(initialMessage);
  }

  function changeMeasurementSystem(system: MeasurementSystem) {
    setMeasurementSystem(system);
    try {
      localStorage.setItem(measurementStorageKey, system);
    } catch {
      // The in-memory preference is already updated.
    }
  }

  async function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (searching) return;

    if (!session) {
      setState("error");
      setMessage("Sign in with Google to search for recipes.");
      return;
    }

    const values = searchIngredientNames(ingredients);

    if (!values.length) {
      ingredientInput.current?.setCustomValidity(
        "Enter at least one ingredient.",
      );

      ingredientInput.current?.reportValidity();
      return;
    }

    const data = new FormData(event.currentTarget);

    const params = new URLSearchParams({
      ingredients: values.join(","),
      mode: String(data.get("mode")),
    });

    for (const key of ["flavor", "foodtype", "texture"]) {
      const value = String(data.get(key) ?? "").trim();

      if (value) params.set(key, value);
    }

    setState("loading");

    setRecipes([]);

    setMessage(
      "Searching recipes…",
    );

    try {
      const token = (await supabase?.auth.getSession())?.data.session?.access_token;
      if (!token) {
        throw new Error("Your sign-in has expired, please sign in again.");
      }

      const response = await fetch(`/api/webscrape?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok)
        throw new Error(payload?.error || "Search failed. Please try again.");

      if (!Array.isArray(payload?.recipes))
        throw new Error("Could not load recipes. Please try again.");

      setRecipes(payload.recipes);

      setState("success");

      setMessage(
        payload.recipes.length
          ? "Check each recipe for extra ingredients."
          : "No recipes found. Try fewer ingredients or Flexible mode.",
      );
    } catch (error) {
      setState("error");

      setMessage(
        error instanceof TypeError
          ? "Cannot connect. Please try again."
          : error instanceof Error
            ? error.message
            : "Search failed. Please try again.",
      );
    }
  }

  return (
    <>
      <header className="flex w-full flex-wrap items-center justify-between gap-y-2 px-5 py-6 sm:px-8 md:flex-nowrap">
        <a className="brand inline-flex items-center gap-1" href="/">
          <img src="/cooket-favicon.png" alt="" width={60} height={60} className="size-15 shrink-0" />

          <span>cooket</span>
        </a>

        {userId && (
          <nav aria-label="Recipe views" className="order-last flex w-full justify-center md:order-none md:w-auto">
            <div className="inline-flex items-center gap-1 rounded-full border border-line bg-sage p-1">
              <button
                type="button"
                aria-pressed={!showingFavorites}
                onClick={() => setFavoritesUserId(null)}
                className="recipe-view-option"
              >
                <span aria-hidden="true" className="recipe-view-search-icon" />
                Search
              </button>
              <button
                type="button"
                aria-pressed={showingFavorites}
                onClick={() => setFavoritesUserId(userId)}
                className="recipe-view-option"
              >
                <span aria-hidden="true" className="text-base leading-none">★</span>
                Favorites
              </button>
            </div>
          </nav>
        )}

        {session ? (
          <div className="flex items-center gap-3">
            <span className="hidden text-sm sm:inline">
              {session.user.email}
            </span>

            <button
              type="button"
              onClick={signOut}
              className="rounded-[9px] bg-forest px-5 py-2.5 text-sm font-semibold text-white"
            >
              Sign out
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={signIn}
            className="rounded-[9px] bg-forest px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign in with Google
          </button>
        )}

      </header>

      <main className="w-full px-5 sm:px-8">
        <section hidden={showingFavorites} className="pt-10 pb-9 text-center sm:pt-15">
          <h1 className="my-4.5 font-display text-[clamp(44px,6vw,70px)] leading-[1.12] tracking-[-2px]">
            Find <em className="text-[#6a8154]">recipes.</em>
          </h1>

        </section>

        <section
          hidden={showingFavorites}
          className="mx-auto max-w-185 rounded-[20px] border border-line bg-paper px-4.5 py-5.5 shadow-[0_8px_40px_#243a2410] sm:p-8"
          aria-labelledby="search-title"
        >
          <form onSubmit={search}>
            <div className="mb-6 flex items-center gap-3">
              <h2 id="search-title" className="font-display text-[26px]">
                Search by ingredients
              </h2>
            </div>

            <label htmlFor="ingredients" className="text-xs font-semibold">
              Ingredients
            </label>

            <textarea
              ref={ingredientInput}
              id="ingredients"
              name="ingredients"
              className="field min-h-21.5 resize-y"
              rows={2}
              required
              maxLength={1000}
              placeholder="e.g. 500 g chicken, 1 cup rice, tomatoes"
              aria-describedby="ingredient-help"
              value={ingredients}
              onChange={(event) => {
                setIngredients(event.target.value);

                event.target.setCustomValidity("");
              }}
            />

            <p id="ingredient-help" className="help">
              Separate ingredients with commas. Amounts are optional. Search matches ingredient names.
            </p>

            <div className="mt-4.5 mb-6 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[10px] text-muted">
                Examples
              </span>

              {["eggs, spinach, cheese", "pasta, tomatoes, garlic"].map(
                (example) => (
                  <button
                    key={example}
                    type="button"
                    className="rounded-full border border-[#dce2cf] bg-[#f0f3e7] px-2.5 py-2 text-[10px] text-forest"
                    onClick={() => {
                      setIngredients(example);

                      ingredientInput.current?.setCustomValidity("");

                      ingredientInput.current?.focus();
                    }}
                  >
                    {example} ↗
                  </button>
                ),
              )}
            </div>

            <fieldset className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <legend className="mb-3 text-xs font-semibold">
                Search mode
              </legend>

              {[
                {
                  value: "flexible",
                  title: "Flexible",
                  description: "Allow extra ingredients.",
                },
                {
                  value: "strict",
                  title: "Strict",
                  description: "Your ingredients + water, oil, salt and pepper.",
                },
              ].map((mode) => (
                <label
                  key={mode.value}
                  className="flex cursor-pointer items-start gap-2 rounded-[10px] border border-line px-3 py-3.75 has-checked:border-[#8d9f7d] has-checked:bg-sage"
                >
                  <input
                    className="mt-0.5 accent-forest"
                    type="radio"
                    name="mode"
                    value={mode.value}
                    defaultChecked={mode.value === "flexible"}
                  />

                  <span>
                    <strong className="block text-xs">{mode.title}</strong>
                    <small className="mt-1.5 block text-[10px] leading-relaxed text-muted">
                      {mode.description}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>

            <details className="my-6 border-t border-line pt-4.5">
              <summary className="text-xs">
                Preferences (optional)
              </summary>

              <div className="mt-4.5 grid gap-3 sm:grid-cols-3">
                {[
                  { name: "flavor", title: "Flavor", example: "spicy" },
                  { name: "foodtype", title: "Food type", example: "soup" },
                  { name: "texture", title: "Texture", example: "crispy" },
                ].map((field) => (
                  <label
                    key={field.name}
                    className="text-xs font-semibold"
                    htmlFor={field.name}
                  >
                    {field.title}
                    <input
                      id={field.name}
                      name={field.name}
                      className="field"
                      placeholder={`e.g. ${field.example}`}
                      maxLength={80}
                    />
                  </label>
                ))}
              </div>

            </details>

            <button
              disabled={searching}
              type="submit"
              className="flex w-full justify-between rounded-[9px] bg-forest px-5 py-4.25 text-[13px] font-semibold text-white hover:bg-[#24462f]"
            >
              {searching ? "Searching…" : "Search recipes"}
              <span aria-hidden="true">→</span>
            </button>
          </form>
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-end gap-2">
          <label htmlFor="recipe-units" className="text-xs font-semibold">Recipe units</label>
          <select
            id="recipe-units"
            className="rounded-[9px] border border-line bg-paper px-3 py-2 text-sm"
            value={measurementSystem}
            onChange={(event) => changeMeasurementSystem(event.target.value as MeasurementSystem)}
          >
            <option value="original">Original</option>
            <option value="metric">Metric</option>
            <option value="us">US customary</option>
          </select>
        </div>

        {showingFavorites && (
          <Favorites key={userId} userId={userId} measurementSystem={measurementSystem} />
        )}
        <section
          hidden={showingFavorites}
          className="pt-11 pb-16"
          aria-labelledby="results-title"
          aria-busy={searching}
        >
          <div className="flex items-start justify-between gap-4 sm:items-center">
            <div>
              <h2 id="results-title" className="font-display text-[26px]">
                Recipes
              </h2>
            </div>

            {state === "success" && (
              <span className="text-xs text-muted">
                {recipes.length} recipe{recipes.length === 1 ? "" : "s"} found
              </span>
            )}
          </div>

          <p
            role="status"
            aria-live="polite"
            className={`py-6 text-[13px] leading-relaxed ${state === "error" ? "text-[#9a3a27]" : "text-muted"}`}
          >
            {message}
          </p>

          <div className="grid gap-5 sm:grid-cols-2">
            {recipes.map((recipe, i) => (
              <RecipeCard key={`${recipe.url}-${i}`} recipe={recipe} measurementSystem={measurementSystem}>
                {userId && <FavoriteButton key={userId} userId={userId} recipe={recipe} />}
              </RecipeCard>
            ))}
          </div>
        </section>
      </main>

    </>
  );
}
