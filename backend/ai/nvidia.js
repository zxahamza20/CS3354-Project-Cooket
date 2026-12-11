// Client for NVIDIA's hosted API (build.nvidia.com), which serves the Nemotron models through an
// OpenAI-style interface. Only the backend calls it; the key never reaches the browser.

const BASE_URL = process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1";
// Small and fast enough to fit inside QR-01's 3 s budget (about 0.5 s a call when measured).
export const CHAT_MODEL = process.env.NVIDIA_CHAT_MODEL ?? "nvidia/nemotron-3.5-bolt-e4b";
export const EMBED_MODEL = process.env.NVIDIA_EMBED_MODEL ?? "nvidia/nemotron-3.5-embed-1b";
const EMBED_BATCH = 32;
const MAX_EMBED_CHARS = 2000;

export function aiEnabled() {
  return Boolean(process.env.NVIDIA_API_KEY) && process.env.AI_DISABLED !== "true";
}

async function post(path, body, { timeoutMs, fetchImpl = fetch }) {
  const response = await fetchImpl(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    // AbortSignal.timeout only accepts whole milliseconds; time left in a search is a fraction (defect D8).
    signal: AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs))),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`NVIDIA API ${path} failed with status ${response.status} ${detail.slice(0, 200)}`);
  }
  return response.json();
}

// Models sometimes wrap JSON in a code fence or add a sentence around it. Takes the first JSON object or array.
export function parseJsonReply(text) {
  const cleaned = String(text ?? "").replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    if (start === -1 || end <= start) throw new Error("Model reply had no JSON");
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

// One chat call that must answer in JSON. Temperature 0 so the same input gives the same answer.
export async function chatJson({ system, user, maxTokens = 600, timeoutMs = 3000, fetchImpl }) {
  const body = await post(
    "/chat/completions",
    {
      model: CHAT_MODEL,
      temperature: 0,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    },
    { timeoutMs, fetchImpl },
  );
  return parseJsonReply(body.choices?.[0]?.message?.content);
}

// Embeds texts for retrieval. inputType is "query" for the user's search and "passage" for recipes.
export async function embed(texts, inputType, { timeoutMs = 5000, fetchImpl } = {}) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH).map((text) => String(text).slice(0, MAX_EMBED_CHARS) || " ");
    const body = await post(
      "/embeddings",
      { model: EMBED_MODEL, input: batch, input_type: inputType, encoding_format: "float", truncate: "END" },
      { timeoutMs, fetchImpl },
    );
    const ordered = [...body.data].sort((a, b) => a.index - b.index);
    vectors.push(...ordered.map((item) => item.embedding));
  }
  return vectors;
}
