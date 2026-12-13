import { createHash } from "node:crypto";
import type { EmbeddingConfig, Match, Memory, VectorIndex } from "../types.js";
import type { MemoryStore } from "./store.js";

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const isHan = /^\p{Script=Han}/u;
function tokens(text: string, singles: Set<string> = new Set()): string[] {
  const parts = text.normalize("NFKC").toLowerCase().match(/\p{Script=Han}+|[a-z0-9_]+/gu) ?? [];
  return parts.flatMap(part => {
    if (!isHan.test(part)) return [part];
    const chars = Array.from(part);
    if (chars.length === 1) return chars;
    const pairs = chars.slice(1).map((c, i) => chars[i]! + c);
    return pairs.concat(chars.filter(c => singles.has(c)));
  });
}

type Ranked = { record: Memory; score: number };
function rank(items: Ranked[]) {
  return items.filter(r => r.score > 0).sort((a, b) => b.score - a.score
    || b.record.date.localeCompare(a.record.date) || a.record.id.localeCompare(b.record.id));
}

export function bm25(rows: Memory[], query: string): Ranked[] {
  const words = new Set(tokens(query));
  if (!rows.length || !words.size) return [];
  const df = new Map<string, number>();
  let total = 0;
  const docs = rows.map(record => {
    const terms = tokens(record.text, words);
    total += terms.length;
    const tf = new Map<string, number>();
    for (const t of terms) if (words.has(t)) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { record, tf, length: terms.length };
  });
  const mean = total / rows.length || 1;
  return rank(docs.map(({ record, tf, length }) => {
    let score = 0;
    for (const [t, freq] of tf) {
      const n = df.get(t)!;
      const idf = Math.log(1 + (rows.length - n + 0.5) / (n + 0.5));
      score += idf * freq * 2.2 / (freq + 1.2 * (0.25 + 0.75 * length / mean));
    }
    return { record, score };
  }));
}

function fuse(local: Ranked[], semantic: Ranked[]): Ranked[] {
  const hits = new Map<string, Ranked>();
  for (const list of [local, semantic]) {
    list.forEach(({ record }, i) => {
      const previous = hits.get(record.id)?.score ?? 0;
      hits.set(record.id, { record, score: previous + 1 / (61 + i) });
    });
  }
  return rank([...hits.values()]);
}

function vector(value: unknown, dim?: number): value is number[] {
  return Array.isArray(value) && value.length > 0 && (dim === undefined || value.length === dim)
    && value.every(Number.isFinite) && value.some(x => x !== 0);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    aa += a[i]! ** 2;
    bb += b[i]! ** 2;
  }
  return dot / Math.sqrt(aa * bb);
}

function endpoint(cfg: EmbeddingConfig): URL | null {
  if (cfg.enabled !== true || !cfg.model.trim()) return null;
  const local = cfg.provider === "ollama";
  if (!local && (!cfg.baseUrl || cfg.provider !== "openai")) return null;
  const url = new URL(cfg.baseUrl ?? "http://127.0.0.1:11434");
  if (url.username || url.password || url.search || url.hash || !["https:", "http:"].includes(url.protocol)) return null;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      && (cfg.allowRemote !== true || url.protocol !== "https:")) return null;
  url.pathname = url.pathname.replace(/\/+$/, "") + (local ? "/api/embed" : "/embeddings");
  return url;
}

async function embed(cfg: EmbeddingConfig, url: URL, input: string[], signal: AbortSignal): Promise<number[][]> {
  const result = await fetch(url, {
    method: "POST", redirect: "error", signal,
    headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: "Bearer " + cfg.apiKey } : {}) },
    body: JSON.stringify({ model: cfg.model, input }),
  });
  if (!result.ok) throw new Error("Embedding unavailable");
  const body = await result.json() as { embeddings?: unknown; data?: { index: number; embedding: unknown }[] };
  let values = body.embeddings;
  if (cfg.provider === "openai") {
    const data = body.data?.sort((a, b) => a.index - b.index);
    if (!data?.every((x, i) => x.index === i)) throw new Error("Invalid embedding order");
    values = data.map(item => item.embedding);
  }
  if (!Array.isArray(values) || values.length !== input.length || !vector(values[0], cfg.dimensions)
      || !values.every(v => vector(v, values[0].length))) throw new Error("Invalid embedding batch");
  return values as number[][];
}

type Entry = VectorIndex["entries"][number];
function indexFor(rows: Memory[], raw: unknown, cfg: EmbeddingConfig, url: URL): VectorIndex {
  const endpointHash = digest(url.href);
  const prev = raw as Partial<VectorIndex> | null;
  const valid = prev?.indexVersion === 1 && prev.model === cfg.model && prev.provider === cfg.provider
    && prev.endpointHash === endpointHash && Number.isSafeInteger(prev.dimensions) && prev.dimensions! > 0
    && (!cfg.dimensions || cfg.dimensions === prev.dimensions) && Array.isArray(prev.entries);
  const byId = new Map<string, Entry>();
  if (valid) for (const row of prev.entries!) {
    if (row && typeof row.id === "string" && vector(row.vector, prev.dimensions)) byId.set(row.id, row);
  }
  const index: VectorIndex = { indexVersion: 1, model: cfg.model, provider: cfg.provider, endpointHash,
    dimensions: valid ? prev.dimensions! : cfg.dimensions ?? 0, entries: [], pending: [] };
  for (const row of rows) {
    const entry = byId.get(row.id);
    if (entry?.contentHash === digest(row.text)) index.entries.push(entry);
    else index.pending.push(row.id);
  }
  return index;
}

/** One deadline for query AND all missing batches, including a provider that ignores abort. */
async function enrich(cfg: EmbeddingConfig, url: URL, rows: Memory[], base: VectorIndex, query: string) {
  const controller = new AbortController();
  const { signal } = controller;
  async function compute() {
    const index: VectorIndex = { ...base, entries: [...base.entries], pending: [...base.pending] };
    const [needle] = await embed(cfg, url, [query], signal);
    if (!needle) throw new Error("Empty query vector");
    if (index.dimensions !== needle.length) {
      index.dimensions = needle.length;
      index.entries = [];
      index.pending = rows.map(r => r.id);
    }
    const pending = new Set(index.pending);
    const missing = rows.filter(r => pending.has(r.id));
    for (let start = 0; start < missing.length; start += 32) {
      signal.throwIfAborted();
      const batch = missing.slice(start, start + 32);
      const values = await embed(cfg, url, batch.map(r => r.text), signal);
      if (values[0]?.length !== needle.length) throw new Error("Inconsistent dimensions");
      batch.forEach((row, i) => index.entries.push({
        id: row.id, contentHash: digest(row.text), vector: values[i]!,
      }));
    }
    signal.throwIfAborted();
    index.pending = [];
    const vectors = new Map(index.entries.map(e => [e.id, e.vector]));
    const semantic = rank(rows.map(record => ({ record, score: cosine(needle, vectors.get(record.id)!) })));
    return { index, semantic };
  }
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("Embedding timeout")); }, 3000);
  });
  try { return await Promise.race([compute(), deadline]); }
  finally { clearTimeout(timer); }
}

export async function recall(
  store: MemoryStore, query: string, topK = 5, cfg?: EmbeddingConfig,
): Promise<Match[]> {
  if (!query.trim() || !store.route.archive) return [];
  const limit = Number.isFinite(topK) ? Math.max(1, Math.min(50, Math.trunc(topK))) : 5;
  const rows = await store.readArchive();
  if (!rows.length) return [];
  let ranked = bm25(rows, query);
  let url: URL | null = null;
  try { if (cfg?.enabled) url = endpoint(cfg); } catch { /* Invalid configuration stays local. */ }
  if (cfg && url) {
    const old = await store.readIndex().catch(() => undefined);
    let index = indexFor(rows, old, cfg, url);
    try {
      const result = await enrich(cfg, url, rows, index, query);
      index = result.index;
      if (result.semantic.length) ranked = fuse(ranked, result.semantic);
    } catch { /* The original index lists all outstanding IDs. */ }
    if (JSON.stringify(index) !== JSON.stringify(old)) {
      await store.saveIndex(rows, index).catch(() => false);
    }
    // Deletion or correction during the network request wins over stale results.
    const current = await store.readArchive();
    if (JSON.stringify(current) !== JSON.stringify(rows)) ranked = bm25(current, query);
  }
  return ranked.slice(0, limit).map(({ record: { id, date, text }, score }) => ({ id, date, text, score }));
}
