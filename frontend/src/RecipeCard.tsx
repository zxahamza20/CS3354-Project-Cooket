export interface ParsedIngredient {
  raw: string;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  name: string;
  note: string;
  optional: boolean;
  heading?: boolean;
}

export interface Recipe {
  title: string;
  url: string;
  ingredients: string[];
  steps: string[];
  matchScore: number;
  matched?: string[];
  missing?: string[];
  parsedIngredients?: ParsedIngredient[];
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

function formatQuantity(value: number) {
  const whole = Math.floor(value);
  const fraction = value - whole;
  const fractions: [number, string][] = [[0.25, "¼"], [0.333, "⅓"], [0.5, "½"], [0.667, "⅔"], [0.75, "¾"]];
  const match = fractions.find(([amount]) => Math.abs(fraction - amount) < 0.02);
  if (fraction < 0.02) return String(whole);
  if (match) return `${whole || ""}${match[1]}`;
  return String(Math.round(value * 100) / 100);
}

// Measurement shown in front of the ingredient, for example "1½ cup". Empty when the line had none.
function measurement(line: ParsedIngredient) {
  if (line.quantity === null) return "";
  const amount = line.quantityMax !== null
    ? `${formatQuantity(line.quantity)}–${formatQuantity(line.quantityMax)}`
    : formatQuantity(line.quantity);
  return line.unit ? `${amount} ${line.unit}` : amount;
}

function formatTime(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

export default function RecipeCard({ recipe }: { recipe: Recipe }) {
  const source = safeSource(recipe.url);
  const lines = recipe.parsedIngredients?.length === recipe.ingredients?.length ? recipe.parsedIngredients : undefined;
  const details = [
    recipe.totalMinutes ? formatTime(recipe.totalMinutes) : "",
    recipe.servings ? `Serves ${recipe.servings.replace(/\s*servings?/i, "")}` : "",
    recipe.rating ? `★ ${recipe.rating.value}${recipe.rating.count ? ` (${recipe.rating.count.toLocaleString()})` : ""}` : "",
  ].filter(Boolean);

  return (
    <article className="rounded-[14px] border border-line bg-paper p-6 wrap-anywhere">
      <div className="flex flex-wrap gap-2">
        {Number.isFinite(recipe.matchScore) && (
          <span className="inline-block rounded-full bg-[#eaf0df] px-2.5 py-1.5 text-[11px] text-forest">
            {recipe.matchScore}% of your ingredients used
          </span>
        )}
        {recipe.ai && (
          <span className="inline-block rounded-full bg-sage px-2.5 py-1.5 text-[11px] text-forest">
            Preference fit {recipe.ai.fit}/10
          </span>
        )}
      </div>

      <h3 className="my-4 font-display text-[25px]">
        {recipe.title || "Untitled recipe"}
      </h3>

      {source && (
        <p className="text-[11px] text-muted">
          {source.hostname.replace(/^www\./, "")}
          {details.length > 0 && ` · ${details.join(" · ")}`}
        </p>
      )}

      {recipe.ai?.reason && (
        <p className="mt-3 text-[12px] leading-relaxed">
          <span className="font-semibold">Why: </span>
          {recipe.ai.reason}
        </p>
      )}

      {!!recipe.missing?.length && (
        <p className="mt-3 text-[11px] text-muted">
          Not used: {recipe.missing.join(", ")}
        </p>
      )}

      {!!recipe.extraIngredients?.length && (
        <p className="mt-1.5 text-[11px] text-muted">
          Also needs: {recipe.extraIngredients.slice(0, 6).join(", ")}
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
            {recipe.ingredients.map((item, i) => {
              const line = lines?.[i];
              const amount = line ? measurement(line) : "";
              if (line?.heading) {
                return <li key={i} className="mt-2 list-none font-semibold -ml-5">{item}</li>;
              }
              return (
                <li key={i}>
                  {amount && <span className="font-semibold">{amount} · </span>}
                  {item}
                </li>
              );
            })}
          </ul>
        ) : (
          <p>See original recipe.</p>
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

        {!!recipe.missingFields?.length && (
          <p className="mt-4 text-[11px] text-muted">
            The source page didn't include: {recipe.missingFields.join(", ")}.
          </p>
        )}
      </details>

      {source && (
        <a
          className="text-xs font-semibold underline underline-offset-4"
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          Original recipe ↗
        </a>
      )}
    </article>
  );
}
