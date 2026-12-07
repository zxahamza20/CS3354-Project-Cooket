import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import type { Session } from "@supabase/supabase-js";

import RecipeCard from "./RecipeCard";
import type { Recipe } from "./RecipeCard";
import { supabase } from "./supabase";

type SearchState = "idle" | "loading" | "success" | "error";

interface SearchMeta {
  source: string;
  ai: {
    enabled: boolean;
    judged: number;
    filteredOut: { title: string; reason: string }[];
    dishes: string[];
  };
}

const initialMessage = "";

export default function App() {

  const [ingredients, setIngredients] = useState("");

  const [recipes, setRecipes] = useState<Recipe[]>([]);

  const [state, setState] = useState<SearchState>("idle");

  const [message, setMessage] = useState(initialMessage);

  const [meta, setMeta] = useState<SearchMeta | null>(null);

  const ingredientInput = useRef<HTMLTextAreaElement>(null);

  const searching = state === "loading";

  const [session, setSession] = useState<Session | null>(null);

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
    setRecipes([]);
    setMeta(null);
    setState("idle");
    setMessage(initialMessage);
  }

  async function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (searching) return;

    if (!session) {
      setState("error");
      setMessage("Sign in with Google to search for recipes.");
      return;
    }

    const values = ingredients
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);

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

    setState("loading");

    setRecipes([]);

    setMeta(null);

    setMessage(
      "Searching recipes…",
    );

    try {
      const token = (await supabase?.auth.getSession())?.data.session?.access_token;

      const response = await fetch(`/api/webscrape?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const payload = await response.json();

      if (!response.ok)
        throw new Error(payload.error || "Search failed. Please try again.");

      if (!Array.isArray(payload.recipes))
        throw new Error("Could not load recipes. Please try again.");

      setRecipes(payload.recipes);

      setMeta(payload.meta ?? null);

      setState("success");

      setMessage(
        payload.recipes.length
          ? "Check each recipe for extra ingredients."
          : String(data.get("mode")) === "strict"
            ? "No recipes found that use only these ingredients. Try Flexible mode."
            : "No recipes found. Try fewer ingredients.",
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
      <header className="flex w-full items-center justify-between px-5 py-6 sm:px-8">
        <a className="brand inline-flex items-center gap-3" href="/">
          <span aria-hidden="true" className="flex size-8.75 shrink-0 items-center justify-center rounded-full bg-forest font-display text-[24px] leading-none tracking-normal text-white">
            <span className="-translate-y-0.5">c.</span>
          </span>

          <span>cooket</span>
        </a>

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
        <section className="pt-10 pb-9 text-center sm:pt-15">
          <h1 className="my-4.5 font-display text-[clamp(44px,6vw,70px)] leading-[1.12] tracking-[-2px]">
            Find <em className="text-[#6a8154]">recipes.</em>
          </h1>

        </section>

        <section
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
              placeholder="e.g. chicken, rice, tomatoes"
              aria-describedby="ingredient-help"
              value={ingredients}
              onChange={(event) => {
                setIngredients(event.target.value);

                event.target.setCustomValidity("");
              }}
            />

            <p id="ingredient-help" className="help">
              Separate ingredients with commas.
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

            <label htmlFor="sort" className="mb-6 block text-xs font-semibold">
              Sort by
              <select id="sort" name="sort" className="field" defaultValue="best">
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
          </form>
        </section>

        <section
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

          {state === "success" && meta?.ai.enabled && (
            <div className="mb-6 rounded-[10px] border border-line bg-sage px-4 py-3 text-[12px] leading-relaxed">
              <p>
                Nemotron checked {meta.ai.judged} recipe{meta.ai.judged === 1 ? "" : "s"} against your preferences
                {meta.ai.dishes.length > 0 && `, and searched for ideas like ${meta.ai.dishes.join(", ")}`}.
              </p>
              {meta.ai.filteredOut.length > 0 && (
                <details className="mt-2">
                  <summary className="text-xs font-semibold">
                    {meta.ai.filteredOut.length} recipe{meta.ai.filteredOut.length === 1 ? "" : "s"} filtered out
                  </summary>
                  <ul className="mt-2 list-disc pl-5">
                    {meta.ai.filteredOut.map((item) => (
                      <li key={item.title}>
                        <span className="font-semibold">{item.title}</span>: {item.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            {recipes.map((recipe, i) => (
              <RecipeCard key={`${recipe.url}-${i}`} recipe={recipe} />
            ))}
          </div>
        </section>
      </main>

    </>
  );
}
