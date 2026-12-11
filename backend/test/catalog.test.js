// Catalog, stores and the NVIDIA client. Oracles: P2 ADR-02 (search stored recipes), P2 R1 (keep working
// when Supabase is down), FR-02, and the OpenAI-style response format the NVIDIA API documents.
// No network: the embedder and fetch are fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCatalog } from "../catalog/catalog.js";
import { createFileStore } from "../catalog/fileStore.js";
import { createMirroredStore } from "../catalog/index.js";
import { cosine, normalize, pack, unpack } from "../catalog/vectors.js";
import { chatJson, embed, parseJsonReply } from "../ai/nvidia.js";

const recipe = (title, ingredients, text = "") => ({ title, url: `https://example.com/${encodeURIComponent(title)}`, ingredients, steps: ["Cook."], text });

const memoryStore = (initial = []) => {
  const saved = [];
  return { name: "memory", saved, loadAll: async () => initial, save: async (fresh) => saved.push(...fresh) };
};

// A fake embedder: one dimension per keyword, so similarity is predictable.
const KEYWORDS = ["spicy", "soup", "sweet", "cake"];
const fakeEmbed = async (texts) => texts.map((text) => KEYWORDS.map((word) => (text.toLowerCase().includes(word) ? 1 : 0.01)));

async function tempDir() {
  return mkdtemp(join(tmpdir(), "cooket-test-"));
}

test("T38 ADR-02: retrieval returns stored recipes that use the searched ingredients, most matched first", async () => {
  const catalog = createCatalog({
    store: memoryStore([
      recipe("Fried rice", ["2 cups rice", "2 eggs"]),
      recipe("Chicken rice", ["1 cup rice", "2 chicken thighs"]),
      recipe("Chocolate cake", ["2 cups flour", "1 cup sugar"]),
    ]),
  });
  await catalog.init();
  const found = catalog.retrieve({ ingredients: ["chicken", "rice"] });
  assert.deepEqual(found.map((item) => item.recipe.title), ["Chicken rice", "Fried rice"]);
  assert.deepEqual(found.map((item) => item.matched), [2, 1]);
});

test("T39 RAG: the vector half adds recipes close to the query even when no ingredient matches", async () => {
  const dir = await tempDir();
  try {
    const catalog = createCatalog({
      store: memoryStore([recipe("Spicy lentil soup", ["1 cup lentils"], "spicy soup"), recipe("Sweet cake", ["1 cup flour"], "sweet cake")]),
      embedPassages: fakeEmbed,
      embeddingsPath: join(dir, "embeddings.json"),
      embedModel: "fake",
    });
    await catalog.init();
    await catalog.embedMissing();
    assert.equal(catalog.vectorCount(), 2);

    const [queryVector] = await fakeEmbed(["spicy soup"]);
    const found = catalog.retrieve({ ingredients: ["chicken"], queryVector, vectorK: 1 });
    assert.deepEqual(found.map((item) => item.recipe.title), ["Spicy lentil soup"]);
    assert.equal(found[0].matched, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T40 embeddings are cached on disk and reused, and a different model's cache is ignored", async () => {
  const dir = await tempDir();
  const path = join(dir, "embeddings.json");
  try {
    const store = memoryStore([recipe("Soup", ["1 onion"], "soup")]);
    const first = createCatalog({ store, embedPassages: fakeEmbed, embeddingsPath: path, embedModel: "fake" });
    await first.init();
    await first.embedMissing();
    assert.equal(JSON.parse(await readFile(path, "utf8")).model, "fake");

    let calls = 0;
    const counting = async (texts) => { calls++; return fakeEmbed(texts); };
    const second = createCatalog({ store, embedPassages: counting, embeddingsPath: path, embedModel: "fake" });
    await second.init();
    await second.embedMissing();
    assert.equal(calls, 0, "cached vectors reused");

    const third = createCatalog({ store, embedPassages: counting, embeddingsPath: path, embedModel: "other" });
    await third.init();
    await third.embedMissing();
    assert.equal(calls, 1, "other model re-embeds");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T41 a failing embedder doesn't break the catalog, retrieval falls back to keywords", async () => {
  const catalog = createCatalog({
    store: memoryStore([recipe("Omelette", ["3 eggs"])]),
    embedPassages: async () => { throw new Error("API down"); },
  });
  await catalog.init();
  assert.equal(await catalog.embedMissing(), 0);
  assert.equal(catalog.retrieve({ ingredients: ["egg"] }).length, 1);
});

test("T42 add() replaces a recipe with the same URL and saves it; missing fields get defaults", async () => {
  const store = memoryStore();
  const catalog = createCatalog({ store });
  await catalog.init();
  await catalog.add([recipe("A", ["1 egg"]), null]);
  await catalog.add([{ ...recipe("A", ["2 eggs"]), steps: undefined }]);
  assert.equal(catalog.size, 1);
  const stored = catalog.all()[0];
  assert.deepEqual(stored.ingredients, ["2 eggs"]);
  assert.deepEqual(stored.steps, []);
  assert.deepEqual(stored.missingFields, ["steps"]);
  assert.equal(stored.rating, null);
  assert.equal(store.saved.length, 2);
});

test("T43 R1: the file store keeps recipes between restarts", async () => {
  const dir = await tempDir();
  try {
    const path = join(dir, "recipes.json");
    const first = createCatalog({ store: createFileStore(path) });
    await first.init();
    await first.add([recipe("Pancakes", ["1 cup flour", "1 egg"])]);
    const second = createCatalog({ store: createFileStore(path) });
    await second.init();
    assert.deepEqual(second.all().map((r) => r.title), ["Pancakes"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T44 R1: when Supabase can't be reached at startup the local mirror is used", async () => {
  const down = { name: "supabase", loadAll: async () => { throw new Error("connection refused"); }, save: async () => {} };
  const mirror = memoryStore([recipe("Local", ["1 egg"])]);
  const store = createMirroredStore(down, mirror);
  const recipes = await store.loadAll();
  assert.deepEqual(recipes.map((r) => r.title), ["Local"]);
});

test("T45 mirrored store merges recipes only the mirror has and prefers the mirror's richer copy", async () => {
  const primary = memoryStore([{ ...recipe("A", ["1 egg"]), rating: undefined }, recipe("B", ["1 egg"])]);
  const mirror = memoryStore([{ ...recipe("A", ["1 egg"]), rating: { value: 5, count: 3 } }, recipe("C", ["1 egg"])]);
  const recipes = await createMirroredStore(primary, mirror).loadAll();
  assert.deepEqual(recipes.map((r) => r.title), ["A", "B", "C"]);
  assert.deepEqual(recipes[0].rating, { value: 5, count: 3 });
});

test("T46 vectors survive packing, and cosine of a normalized vector with itself is 1", () => {
  const vector = normalize([3, 4, 0]);
  assert.deepEqual([...unpack(pack(vector))], [...vector]);
  assert.ok(Math.abs(cosine(vector, vector) - 1) < 1e-6);
});

test("T47 model replies wrapped in code fences or prose still parse; no JSON is an error", () => {
  assert.deepEqual(parseJsonReply('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonReply('Sure! {"queries":["x"]} Hope that helps'), { queries: ["x"] });
  assert.throws(() => parseJsonReply("no json here"), /no JSON/);
});

test("T48 the NVIDIA client sends the OpenAI-style request and reads the reply", async () => {
  process.env.NVIDIA_API_KEY ??= "test-key";
  let sent;
  const fetchImpl = async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return url.endsWith("/embeddings")
      ? Response.json({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] })
      : Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
  };
  assert.deepEqual(await chatJson({ system: "s", user: "u", fetchImpl }), { ok: true });
  assert.equal(sent.body.temperature, 0);
  assert.deepEqual(sent.body.messages.map((m) => m.role), ["system", "user"]);

  assert.deepEqual(await embed(["a", "b"], "passage", { fetchImpl }), [[1], [2]], "ordered by index");
  assert.equal(sent.body.input_type, "passage");
});

test("T49 an NVIDIA API error status becomes a thrown error the caller can fall back from", async () => {
  process.env.NVIDIA_API_KEY ??= "test-key";
  const fetchImpl = async () => new Response("gone", { status: 410 });
  await assert.rejects(chatJson({ system: "s", user: "u", fetchImpl }), /status 410/);
});

test("T70 D8: a fractional time limit is accepted (search time left is never a whole number)", async () => {
  process.env.NVIDIA_API_KEY ??= "test-key";
  const fetchImpl = async (_url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ choices: [{ message: { content: "{}" } }] });
  };
  assert.deepEqual(await chatJson({ system: "s", user: "u", timeoutMs: 1190.59, fetchImpl }), {});
});
