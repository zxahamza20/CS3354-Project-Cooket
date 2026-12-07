// Small helpers for the embedding index: cosine similarity, and packing vectors as base64 so the
// cache file stays small (a 2048-number vector is about 11 KB as base64 floats, 40 KB as JSON numbers).

export function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (value) => value / length);
}

// Both vectors must already be normalized, so the dot product is the cosine similarity.
export function cosine(a, b) {
  let sum = 0;
  const size = Math.min(a.length, b.length);
  for (let i = 0; i < size; i++) sum += a[i] * b[i];
  return sum;
}

export function pack(vector) {
  return Buffer.from(Float32Array.from(vector).buffer).toString("base64");
}

export function unpack(text) {
  const bytes = Buffer.from(text, "base64");
  // Copy into a fresh buffer: Node's pooled buffers aren't always aligned to 4 bytes.
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

// The k items with the highest score, highest first.
export function topK(items, score, k) {
  return items
    .map((item) => ({ item, score: score(item) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
