import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  decodeFavoritesBackup,
  encodeFavoritesBackup,
  importFavorites,
  maxBackupBytes,
} from "./favoriteBackup";
import { loadFavorites, saveFavorite } from "./favoritesApi";

function downloadBackup(contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "cooket-favorites.json";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface FavoritesBackupControlsProps {
  userId: string;
  onRestore: () => void;
}

export default function FavoritesBackupControls({ userId, onRestore }: FavoritesBackupControlsProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<"import" | "export" | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => () => active.current?.abort(), []);

  async function run(action: "import" | "export", task: (signal: AbortSignal) => Promise<string>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(action);
    setMessage("");

    try {
      const result = await task(controller.signal);
      if (!controller.signal.aborted) setMessage(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof Error ? error.message : "Favorites backup is unavailable.");
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  function exportBackup() {
    void run("export", async (signal) => {
      const recipes = await loadFavorites(userId, signal);
      signal.throwIfAborted();
      downloadBackup(encodeFavoritesBackup(recipes));
      return `Exported ${recipes.length} favorite${recipes.length === 1 ? "" : "s"}.`;
    });
  }

  function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    void run("import", async (signal) => {
      if (file.size > maxBackupBytes) throw new Error("Choose a backup up to 10 MiB.");
      const recipes = decodeFavoritesBackup(await file.text());
      const { imported, existing, remaining } = await importFavorites(
        recipes,
        (recipe) => saveFavorite(userId, recipe, signal),
        signal,
      );
      if (recipes.length === 0) return "This backup has no favorites.";
      onRestore();
      const counts = `Added ${imported}. Already saved ${existing}.`;
      if (remaining === 0) return `Import complete. ${counts}`;
      return `Import stopped. ${counts} Remaining ${remaining}. Import the same file to retry.`;
    });
  }

  const buttonStyle = "rounded-[9px] border border-line bg-paper px-3 py-2 text-xs font-semibold text-forest hover:bg-[#eaf0df] disabled:opacity-60";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={exportBackup} disabled={!!busy} className={buttonStyle}>
          {busy === "export" ? "Exporting…" : "Export favorites"}
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} disabled={!!busy} className={buttonStyle}>
          {busy === "import" ? "Importing…" : "Import favorites"}
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importBackup} />
      </div>
      <p className="mt-2 text-xs text-muted" role="status">{message}</p>
    </div>
  );
}
