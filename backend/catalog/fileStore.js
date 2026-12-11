// Stores the recipe catalog in a local JSON file, for when Supabase isn't configured or can't be reached (risk R1).
// The file holds scraped third-party content, so it is git-ignored and never committed.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export function createFileStore(path) {
  let writing = Promise.resolve();

  return {
    name: "file",

    async loadAll() {
      try {
        const data = JSON.parse(await readFile(path, "utf8"));
        return Array.isArray(data.recipes) ? data.recipes : [];
      } catch (error) {
        if (error.code !== "ENOENT") console.error(`Reading ${path} failed, starting empty: ${error.message}`);
        return [];
      }
    },

    // Writes the whole catalog. Writes are queued and go through a temp file, so a crash mid-write
    // can't leave a half-written catalog.
    async save(_fresh, recipes) {
      writing = writing.then(async () => {
        await mkdir(dirname(path), { recursive: true });
        const temp = `${path}.tmp`;
        await writeFile(temp, JSON.stringify({ savedAt: new Date().toISOString(), recipes }));
        await rename(temp, path);
      }).catch((error) => console.error(`Saving ${path} failed: ${error.message}`));
      return writing;
    },
  };
}
