import type { ReactNode } from "react";
import { formatIngredient } from "./measurements";
import type { MeasurementSystem } from "./measurements";

export interface Recipe {
  title: string;
  url: string;
  ingredients: string[];
  steps: string[];
  matchScore?: number;
  matched?: string[];
  missing?: string[];
  parsedIngredients?: { heading?: boolean }[];
  extraIngredients?: string[];
  totalMinutes?: number | null;
  servings?: string | null;
  rating?: { value: number; count: number | null } | null;
  missingFields?: string[];
  ai?: { fit: number; keep: boolean; reason: string };
}

function safeSource(value: string): URL | undefined {
  try {
    const url = new URL(value);

    return ["http:", "https:"].includes(url.protocol) ? url : undefined;

  } catch {
    return undefined;
  }
}

function formatTime(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

interface RecipeCardProps {
  recipe: Recipe;
  measurementSystem: MeasurementSystem;
  children?: ReactNode;
}

export default function RecipeCard({ recipe, measurementSystem, children }: RecipeCardProps) {
  const source = safeSource(recipe.url);
  const lines = recipe.parsedIngredients?.length === recipe.ingredients?.length
    ? recipe.parsedIngredients
    : undefined;
  const servings = recipe.servings?.replace(/^\s*serves\s+|\s+servings?\s*$/gi, "").trim();
  const details = [
    source?.hostname.replace(/^www\./, ""),
    recipe.totalMinutes ? formatTime(recipe.totalMinutes) : "",
    servings ? `Serves ${servings}` : "",
    recipe.rating ? `★ ${recipe.rating.value}${recipe.rating.count ? ` (${recipe.rating.count.toLocaleString()})` : ""}` : "",
  ].filter(Boolean);

  return (
    <article className="flex flex-col items-start rounded-[14px] border border-line bg-paper p-6 wrap-anywhere">
      <div className="flex flex-wrap gap-2">
        {Number.isFinite(recipe.matchScore) && (
          <span className="rounded-full bg-[#eaf0df] px-2.5 py-1.5 text-[11px] text-forest">
            {recipe.matchScore}% of your ingredients used
          </span>
        )}
        {recipe.ai && (
          <span className="rounded-full bg-sage px-2.5 py-1.5 text-[11px] text-forest">
            Preference fit {recipe.ai.fit}/10
          </span>
        )}
      </div>

      <h3 className="my-4 font-display text-[25px]">
        {recipe.title || "Untitled recipe"}
      </h3>

      {details.length > 0 && <p className="text-[11px] text-muted">{details.join(" · ")}</p>}

      {recipe.ai?.reason && (
        <p className="mt-3 text-[12px] leading-relaxed">
          <span className="font-semibold">Why it matched </span>{recipe.ai.reason}
        </p>
      )}
      {!!recipe.missing?.length && (
        <p className="mt-3 text-[11px] text-muted">
          Not used: {recipe.missing.join(", ")}
        </p>
      )}

      {!!recipe.extraIngredients?.length && (
        <p className="mt-1.5 text-[11px] text-muted">
          Also needs {recipe.extraIngredients.slice(0, 6).join(", ")}
          {recipe.extraIngredients.length > 6 && ` and ${recipe.extraIngredients.length - 6} more`}
        </p>
      )}

      <details className="my-5 text-[13px] leading-relaxed">
        <summary className="text-xs font-semibold">
          Recipe details
        </summary>

        <h4 className="mt-4 mb-2 text-xs font-semibold">Ingredients</h4>
        {recipe.ingredients?.length ? (
          <ul className="list-disc pl-5">
            {recipe.ingredients.map((item, i) => (
              <li key={i} className={lines?.[i]?.heading ? "-ml-5 mt-2 list-none font-semibold" : undefined}>
                {lines?.[i]?.heading ? item : formatIngredient(item, measurementSystem)}
              </li>
            ))}
          </ul>
        ) : (
          <p>See original recipe.</p>
        )}

        {!!recipe.missingFields?.length && (
          <p className="mt-4 text-[11px] text-muted">
            Details unavailable from the source include {recipe.missingFields.join(", ")}.
          </p>
        )}

        <h4 className="mt-4 mb-2 text-xs font-semibold">Instructions</h4>
        {recipe.steps?.length ? (
          <ol className="list-decimal pl-5">
            {recipe.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        ) : (
          <p>See original recipe.</p>
        )}
      </details>

      {(source || children) && (
        <footer className="mt-auto flex w-full flex-wrap items-end justify-end gap-2">
          {source && (
            <a
              className="mr-auto py-2 text-xs font-semibold underline underline-offset-4"
              href={source.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              Original recipe ↗
            </a>
          )}
          {children}
        </footer>
      )}
    </article>
  );
}
