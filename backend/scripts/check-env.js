// Prints which settings the backend can see, never their values.
// Run with: npm run check-env
const KEYS = [
  ["TAVILY_API_KEY", "required, web search"],
  ["NVIDIA_API_KEY", "AI agent (Nemotron), without it searches use the non-AI path"],
  ["SUPABASE_URL", "required for login and the recipe catalog"],
  ["SUPABASE_SECRET_KEY", "required for login and the recipe catalog"],
];

for (const [key, purpose] of KEYS) {
  console.log(`${process.env[key] ? "set    " : "MISSING"}  ${key}  (${purpose})`);
}
