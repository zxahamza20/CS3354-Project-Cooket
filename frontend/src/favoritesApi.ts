import type { FavoriteRecipe } from "./favoriteBackup";
import { supabase } from "./supabase";

async function requestFavorites(userId: string, options: RequestInit) {
  const session = (await supabase?.auth.getSession())?.data.session;
  if (!session || session.user.id !== userId) {
    throw new Error("Sign in with Google to use favorites.");
  }

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);
  const response = await fetch("/api/favorites", { ...options, headers });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw new Error(payload?.error || "Favorites are unavailable. Please try again.");
  }
  return payload;
}

export async function loadFavorites(userId: string, signal: AbortSignal): Promise<FavoriteRecipe[]> {
  const payload = await requestFavorites(userId, { signal });
  if (!Array.isArray(payload.recipes)) throw new Error("Could not load your favorites.");
  return payload.recipes;
}

// The API returns true when this account already has this URL.
export async function saveFavorite(
  userId: string,
  { url, title, ingredients, steps }: FavoriteRecipe,
  signal?: AbortSignal,
): Promise<boolean> {
  const payload = await requestFavorites(userId, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, title, ingredients, steps }),
    signal,
  });
  if (typeof payload.alreadySaved !== "boolean") throw new Error("Unexpected save response.");
  return payload.alreadySaved;
}
