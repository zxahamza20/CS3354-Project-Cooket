import { Router, json } from "express";
import { requireUser } from "../auth/requireUser.js";
import { supabase } from "../db/client.js";

const router = Router();
const recipeColumns = "url, title, ingredients, steps";
const pageSize = 100;

function readRecipe(body) {
  if (typeof body?.url !== "string") return null;
  const { title = "", ingredients, steps } = body;
  const hasRecipeLines = [ingredients, steps].every((lines) =>
    Array.isArray(lines) && lines.every((line) => typeof line === "string"),
  );
  if (typeof title !== "string" || !hasRecipeLines) return null;

  const url = URL.parse(body.url);
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  url.hash = "";
  if (url.href.length > 2048) return null;

  return { url: url.href, title: title.trim() || "Untitled recipe", ingredients, steps };
}

router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, requireUser);

router.get("/", async (req, res) => {
  const recipes = [];
  let lastUrl;
  // The account's unique URL key keeps concurrent saves from shifting pages.
  for (;;) {
    const query = supabase.from("favorites")
      .select(`${recipeColumns}, saved_at`)
      .eq("user_id", req.user.id)
      .order("url")
      .limit(pageSize);
    if (lastUrl) query.gt("url", lastUrl);
    const { data, error } = await query;

    if (error) {
      console.error("Favorites lookup failed:", error.message);
      return res.status(502).json({ error: "Could not load your favorites. Please try again." });
    }
    recipes.push(...data);
    if (data.length < pageSize) break;
    lastUrl = data.at(-1).url;
  }
  recipes.sort((a, b) => Date.parse(b.saved_at) - Date.parse(a.saved_at));
  return res.json({
    recipes: recipes.map(({ url, title, ingredients, steps }) => ({ url, title, ingredients, steps })),
  });
});

router.post("/", json({ limit: "256kb" }), async (req, res) => {
  const recipe = readRecipe(req.body);
  if (!recipe) {
    return res.status(400).json({ error: "A valid recipe is required." });
  }

  const { data, error } = await supabase.from("favorites")
    .upsert({ ...recipe, user_id: req.user.id }, {
      onConflict: "user_id,url",
      ignoreDuplicates: true,
    })
    .select("url");

  if (error) {
    console.error("Favorite save failed:", error.message);
    return res.status(502).json({ error: "Could not save this recipe. Please try again." });
  }
  const alreadySaved = data.length === 0;
  return res.status(alreadySaved ? 200 : 201).json({ alreadySaved });
});

export default router;
