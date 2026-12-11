/**
 * Upserts a small fixture catalog so teammates can demo a cache hit without scraping.
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY. Never commits keys.
 *
 * Run from backend/: npm run seed:demo
 */
import { supabase } from "./client.js";
import { createRecipeStore } from "./recipeStore.js";

const fixtures = [
  {
    url: "https://example.com/cooket-seed/garlic-tomato-pasta",
    title: "Garlic Tomato Pasta",
    ingredients: ["12 oz pasta", "4 ripe tomatoes", "3 cloves garlic", "2 tbsp olive oil", "salt"],
    steps: ["Boil pasta.", "Cook garlic and tomatoes.", "Toss with pasta."],
    text: "seed fixture pasta tomatoes garlic",
  },
  {
    url: "https://example.com/cooket-seed/tomato-garlic-spaghetti",
    title: "Tomato Garlic Spaghetti",
    ingredients: ["spaghetti", "tomatoes", "garlic", "basil", "olive oil"],
    steps: ["Cook spaghetti.", "Simmer tomatoes and garlic.", "Combine and serve."],
    text: "seed fixture spaghetti tomatoes garlic",
  },
  {
    url: "https://example.com/cooket-seed/pasta-pomodoro",
    title: "Pasta Pomodoro",
    ingredients: ["pasta", "tomato", "garlic clove", "parmesan", "black pepper"],
    steps: ["Boil pasta.", "Make a tomato garlic sauce.", "Finish with parmesan."],
    text: "seed fixture pasta tomato garlic",
  },
  {
    url: "https://example.com/cooket-seed/chicken-rice-bowl",
    title: "Chicken Rice Bowl",
    ingredients: ["1 cup rice", "2 chicken thighs", "2 cloves garlic", "soy sauce"],
    steps: ["Cook rice.", "Pan-fry chicken with garlic.", "Serve over rice."],
    text: "seed fixture chicken rice garlic",
  },
  {
    url: "https://example.com/cooket-seed/egg-flour-pancakes",
    title: "Simple Pancakes",
    ingredients: ["1 cup flour", "1 egg", "1 cup milk", "1 tbsp sugar"],
    steps: ["Mix batter.", "Cook on a skillet."],
    text: "seed fixture flour egg milk",
  },
];

if (!supabase) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY. Copy backend/env.example to backend/.env.local first.");
  process.exit(1);
}

const store = createRecipeStore(supabase);
const result = await store.saveRecipes(fixtures);

if (result.error) {
  console.error(`Seed failed: ${result.error.message}`);
  console.error("Check that SUPABASE_URL still resolves (project not paused/deleted) and schema.sql was run.");
  process.exit(1);
}

console.log(`Seeded ${result.saved} recipes into the recipes table.`);
console.log('Try a signed-in search for "pasta, tomatoes, garlic" to hit the stored catalog.');
