import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import type { Session } from "@supabase/supabase-js";

import Favorites, { FavoriteButton } from "./Favorites";
import { searchIngredientNames } from "./measurements";
import type { MeasurementSystem } from "./measurements";
import RecipeCard from "./RecipeCard";
import type { Recipe } from "./RecipeCard";
import { supabase } from "./supabase";

const measurementStorageKey = "cooket-measurement-system";
const recipesPath = "/recipes";

interface RecipeSearch {
  ingredients: string;
  query: string;
}

interface SearchResult {
  search: RecipeSearch;
  userId: string;
  recipes: Recipe[];
  error?: string;
  meta?: {
    ai: {
      enabled: boolean;
      judged: number;
      filteredOut: { title: string; reason: string }[];
      dishes: string[];
    };
  };
}

function readRecipeSearch(): RecipeSearch | null {
  if (window.location.pathname !== recipesPath) return null;
  const search = window.history.state?.cooketSearch;
  if (typeof search?.ingredients !== "string" || typeof search?.query !== "string") return null;
  return search;
}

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
  const [recipeSearch, setRecipeSearch] = useState(readRecipeSearch);
  const [ingredients, setIngredients] = useState(recipeSearch?.ingredients ?? "");
  const [formDefaults] = useState(() => new URLSearchParams(recipeSearch?.query));
  const [result, setResult] = useState<SearchResult | null>(null);
  const [formMessage, setFormMessage] = useState("");
  const [measurementSystem, setMeasurementSystem] = useState(readMeasurementSystem);

  const ingredientInput = useRef<HTMLTextAreaElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);

  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [favoritesUserId, setFavoritesUserId] = useState<string | null>(null);
  const userId = session?.user.id;
  const showingFavorites = !!userId && favoritesUserId === userId;
  const showingResults = recipeSearch !== null && !showingFavorites;
  const activeResult = result?.search === recipeSearch && result?.userId === userId ? result : null;
  const recipes = activeResult?.recipes ?? [];
  const ai = activeResult?.meta?.ai;
  const searching = showingResults && (session === undefined || (!!userId && !activeResult));
  const emptyResultsMessage = new URLSearchParams(recipeSearch?.query).get("mode") === "strict"
    ? "No recipes found that use only these ingredients. Try Flexible mode."
    : "No recipes found. Try fewer ingredients.";
  const resultsMessage = searching
    ? "Searching recipes…"
    : !userId
      ? "Sign in with Google to search for recipes."
      : activeResult?.error || (recipes.length
        ? "Check each recipe for extra ingredients."
        : emptyResultsMessage);

  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return;
    }

    supabase.auth.getSession().then(({ data }) => setSession(data.session));

    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    function restorePage() {
      setRecipeSearch(readRecipeSearch());
      setFavoritesUserId(null);
      setFormMessage("");
    }
    window.addEventListener("popstate", restorePage);
    return () => window.removeEventListener("popstate", restorePage);
  }, []);

  useEffect(() => {
    if (!recipeSearch || !userId) return;
    const search = recipeSearch;
    const account = userId;
    const controller = new AbortController();

    async function loadRecipes() {
      try {
        const current = (await supabase?.auth.getSession())?.data.session;
        if (controller.signal.aborted) return;
        if (current?.user.id !== account) {
          throw new Error("Your sign-in has expired, please sign in again.");
        }

        const response = await fetch(`/api/webscrape?${search.query}`, {
          headers: { Authorization: `Bearer ${current.access_token}` },
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Search failed. Please try again.");
        if (!Array.isArray(payload?.recipes)) throw new Error("Could not load recipes. Please try again.");
        if (!controller.signal.aborted) {
          setResult({ search, userId: account, recipes: payload.recipes, meta: payload.meta });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof TypeError
          ? "Cannot connect. Please try again."
          : error instanceof Error ? error.message : "Search failed. Please try again.";
        setResult({ search, userId: account, recipes: [], error: message });
      }
    }
    void loadRecipes();
    return () => controller.abort();
  }, [recipeSearch, userId]);

  useEffect(() => {
    if (showingResults) {
      window.scrollTo(0, 0);
      resultsHeading.current?.focus({ preventScroll: true });
    }
  }, [showingResults, recipeSearch]);

  function openSearch() {
    if (window.location.pathname === recipesPath) window.history.pushState(null, "", "/");
    setRecipeSearch(null);
    setFavoritesUserId(null);
    setResult(null);
    setFormMessage("");
  }

  function editSearch() {
    if (recipeSearch) {
      const params = new URLSearchParams(recipeSearch.query);
      setIngredients(recipeSearch.ingredients);
      const form = ingredientInput.current?.form;
      if (form) {
        const sort = form.elements.namedItem("sort");
        if (sort instanceof HTMLSelectElement) sort.value = params.get("sort") ?? "best";
        for (const input of form.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
          input.checked = input.value === params.get("mode");
        }
        for (const name of ["flavor", "foodtype", "texture"]) {
          const input = form.elements.namedItem(name);
          if (input instanceof HTMLInputElement) input.value = params.get(name) ?? "";
        }
      }
    }
    openSearch();
    requestAnimationFrame(() => ingredientInput.current?.focus());
  }

  function openFavorites() {
    openSearch();
    setFavoritesUserId(userId ?? null);
  }

  async function signIn() {
    if (!supabase) {
      setFormMessage("Sign-in is not available right now.");
      return;
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });

    if (error) setFormMessage("Could not start sign-in. Please try again.");
  }

  async function signOut() {
    await supabase?.auth.signOut();
    openSearch();
  }

  function changeMeasurementSystem(system: MeasurementSystem) {
    setMeasurementSystem(system);
    try {
      localStorage.setItem(measurementStorageKey, system);
    } catch {
      // The in-memory preference is already updated.
    }
  }

  function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (searching) return;

    if (!session) {
      setFormMessage("Sign in with Google to search for recipes.");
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
      sort: String(data.get("sort") ?? "best"),
    });

    for (const key of ["flavor", "foodtype", "texture"]) {
      const value = String(data.get(key) ?? "").trim();

      if (value) params.set(key, value);
    }

    const nextSearch = { ingredients, query: params.toString() };
    window.history.pushState({ cooketSearch: nextSearch }, "", recipesPath);
    setFormMessage("");
    setRecipeSearch(nextSearch);
  }

  const recipeUnits = (
    <div className="flex flex-wrap items-center gap-2">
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
  );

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
                onClick={editSearch}
                className="recipe-view-option"
              >
                <span aria-hidden="true" className="recipe-view-search-icon" />
                Search
              </button>
              <button
                type="button"
                aria-pressed={showingFavorites}
                onClick={openFavorites}
                className="recipe-view-option"
              >
                <span aria-hidden="true" className="text-base leading-none">★</span>
                Favorites
              </button>
            </div>
          </nav>
        )}

        {session ? (
          <details
            className="relative"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary aria-label="Account" className="flex size-11 list-none items-center justify-center rounded-full border border-line bg-paper text-forest hover:bg-sage [&::-webkit-details-marker]:hidden">
              <span className="person-icon" aria-hidden="true" />
            </summary>
            <div className="absolute right-0 z-10 mt-2 w-max rounded-xl border border-line bg-paper p-1 shadow-md">
              <button
                type="button"
                onClick={signOut}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-forest hover:bg-sage"
              >
                Sign out
              </button>
            </div>
          </details>
        ) : (
          <button
            type="button"
            onClick={signIn}
            className="inline-flex items-center gap-2 rounded-full bg-forest px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#24462f]"
          >
            <span className="person-icon" aria-hidden="true" />
            Sign in
          </button>
        )}

      </header>

      <main className="w-full px-5 sm:px-8">
        <section hidden={showingFavorites || showingResults} className="pt-10 pb-9 text-center sm:pt-15">
          <h1 className="my-4.5 font-display text-[clamp(44px,6vw,70px)] leading-[1.12] tracking-[-2px]">
            Find <em className="text-[#6a8154]">recipes.</em>
          </h1>

        </section>

        <section
          hidden={showingFavorites || showingResults}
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
                    defaultChecked={mode.value === (formDefaults.get("mode") ?? "flexible")}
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
                      defaultValue={formDefaults.get(field.name) ?? ""}
                      maxLength={80}
                    />
                  </label>
                ))}
              </div>

            </details>

            <label htmlFor="sort" className="mb-6 block text-xs font-semibold">
              Sort by
              <select id="sort" name="sort" className="field" defaultValue={formDefaults.get("sort") ?? "best"}>
                <option value="best">Best match</option>
                <option value="popular">Most popular (site ratings)</option>
              </select>
            </label>

            <button
              disabled={searching}
              type="submit"
              className="flex w-full justify-between rounded-[9px] bg-forest px-5 py-4.25 text-[13px] font-semibold text-white hover:bg-[#24462f]"
            >
              {searching ? "Searching…" : "Search recipes"}
              <span aria-hidden="true">→</span>
            </button>
            {formMessage && (
              <p role="status" className="mt-3 text-sm text-[#9a3a27]">{formMessage}</p>
            )}
          </form>
        </section>

        {showingFavorites && (
          <>
            <div className="mx-auto mt-6 flex max-w-6xl justify-end">{recipeUnits}</div>
            <Favorites key={userId} userId={userId} measurementSystem={measurementSystem} />
          </>
        )}
        {showingResults && (
          <section className="mx-auto max-w-7xl pt-7 pb-16" aria-labelledby="results-title">
            <button type="button" onClick={editSearch} className="text-sm font-semibold text-forest hover:underline">
              <span aria-hidden="true">← </span>Edit search
            </button>

            <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 id="results-title" ref={resultsHeading} tabIndex={-1} className="font-display text-[36px]">
                  Recipes
                </h1>
                {activeResult && !activeResult.error && (
                  <span className="text-xs text-muted">
                    {recipes.length} recipe{recipes.length === 1 ? "" : "s"} found
                  </span>
                )}
              </div>
              {recipeUnits}
            </div>

            <p
              role="status"
              className={`py-6 text-[13px] leading-relaxed ${activeResult?.error || formMessage ? "text-[#9a3a27]" : "text-muted"}`}
            >
              {formMessage || resultsMessage}
            </p>

            {ai?.enabled && (ai.judged > 0 || ai.dishes.length > 0) && (
              <div className="mb-6 rounded-[10px] border border-line bg-sage px-4 py-3 text-[12px] leading-relaxed">
                {ai.judged > 0 && (
                  <p>
                    Nemotron checked {ai.judged} recipe{ai.judged === 1 ? "" : "s"} against your preferences.
                  </p>
                )}
                {ai.dishes.length > 0 && <p>Search ideas included {ai.dishes.join(", ")}.</p>}
                {ai.filteredOut.length > 0 && (
                  <details className="mt-2">
                    <summary className="text-xs font-semibold">
                      {ai.filteredOut.length} recipe{ai.filteredOut.length === 1 ? "" : "s"} filtered out
                    </summary>
                    <ul className="mt-2 list-disc pl-5">
                      {ai.filteredOut.map((item, index) => (
                        <li key={`${item.title}-${index}`}>
                          <span className="font-semibold">{item.title}</span> — {item.reason}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2" aria-busy={searching}>
              {recipes.map((recipe, i) => (
                <RecipeCard key={`${recipe.url}-${i}`} recipe={recipe} measurementSystem={measurementSystem}>
                  {userId && <FavoriteButton key={userId} userId={userId} recipe={recipe} />}
                </RecipeCard>
              ))}
            </div>
          </section>
        )}
      </main>

    </>
  );
}
