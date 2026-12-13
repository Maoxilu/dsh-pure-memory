import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EmbeddingConfig, VectorIndex } from "../src/types.js";
import { recall } from "../src/core/retrieval.js";
import { fixture, fact } from "./helpers.js";

const ollama: EmbeddingConfig = { enabled: true, provider: "ollama", model: "demo" };
const remote: EmbeddingConfig = {
  enabled: true, provider: "openai", model: "other", baseUrl: "https://example.invalid/v1",
};
const a = fact("a", "用户喜欢海洋摄影");
const b = fact("b", "The user enjoys photography and hiking.");
async function sample(t: TestContext) {
  const data = await fixture(t);
  await data.store.appendMemory(a);
  await data.store.appendMemory(b);
  return { ...data, path: join(data.dir, "vectors.json") };
}

function fake(t: TestContext, dimensions = 2) {
  const calls: { url: string; input: string[]; redirect: string | undefined }[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    const { input } = JSON.parse(String(options.body)) as { input: string[] };
    calls.push({ url: url.href, input, redirect: options.redirect });
    // The second entry is the semantic hit, even when the first wins BM25.
    const embeddings = input.map(text => {
      const v: number[] = Array(dimensions).fill(0);
      v[text === a.text ? 1 : 0] = 1;
      return v;
    });
    return url.pathname === "/api/embed"
      ? Response.json({ embeddings })
      : Response.json({ data: embeddings.map((embedding, index) => ({ index, embedding })).reverse() });
  });
  return calls;
}

test("默认本地 BM25 兼顾中文双字、单字和英文，过滤失效与删除项", async t => {
  const { store, dir } = await sample(t);
  const calls = fake(t);
  assert.equal((await recall(store, "海洋摄影"))[0]?.id, "a");
  assert.equal((await recall(store, "海"))[0]?.id, "a");
  assert.equal((await recall(store, "HIKING"))[0]?.id, "b");
  assert.equal((await recall(store, "海洋 hiking", 1)).length, 1);
  assert.deepEqual(await recall(store, " "), []);
  await store.appendMemory(fact("c", "用户改为学习绘画", ["a"]));
  assert.deepEqual(await recall(store, "摄影"), []);
  await store.deleteMemory("b");
  assert.deepEqual(await recall(store, "hiking"), []);
  assert.deepEqual(calls, []);
  assert.deepEqual(await readdir(dir), ["archive.jsonl"]);
});

test("语义增强只混排有效档案，缓存可复用并能从原文重建", async t => {
  const { store, path, dir } = await sample(t);
  const source = await readFile(join(dir, "archive.jsonl"));
  const calls = fake(t);
  const run = () => recall(store, "海洋", 5, ollama);
  const initial = await run();
  assert.deepEqual(initial.map(m => m.id).sort(), ["a", "b"]);
  assert.equal(calls[0]?.url, "http://127.0.0.1:11434/api/embed");
  assert.deepEqual(calls[1]?.input, [a.text, b.text]);
  const cache = await readFile(path, "utf8");
  const parsed = JSON.parse(cache) as VectorIndex;
  assert.equal(parsed.indexVersion, 1);
  assert.equal(parsed.model, "demo");
  assert.equal(parsed.dimensions, 2);
  assert.equal(parsed.entries.length, 2);
  assert.match(parsed.entries[0]!.contentHash, /^[a-f0-9]{64}$/);
  assert.ok(!cache.includes(a.text));
  await run();
  assert.equal(calls.length, 3);
  await rm(path);
  assert.deepEqual(await run(), initial);
  assert.deepEqual(calls.at(-1)?.input, [a.text, b.text]);
  assert.equal(await readFile(path, "utf8"), cache);
  assert.deepEqual(await readFile(join(dir, "archive.jsonl")), source);
  await store.appendMemory(fact("c", "用户喜欢爬山", ["b"]));
  assert.ok(!(await run()).some(m => m.id === "b"));
  assert.deepEqual(calls.at(-1)?.input, ["用户喜欢爬山"]);
});

test("换模型、端点、版本、维度、损坏缓存时重建，文本哈希变化时只更新一条", async t => {
  const { store, path } = await sample(t);
  const calls = fake(t, 3);
  const run = (cfg = ollama) => recall(store, "photo", 5, cfg);
  await run();
  const cache = JSON.parse(await readFile(path, "utf8")) as VectorIndex;
  for (const bad of ["{", JSON.stringify({ ...cache, indexVersion: 2 }), JSON.stringify({ ...cache, dimensions: 2 }),
    JSON.stringify({ ...cache, dimensions: 2, entries: cache.entries.map(e => ({ ...e, vector: [1, 0] })) })]) {
    await writeFile(path, bad);
    const before = calls.length;
    await run();
    assert.equal(calls.length, before + 2);
    assert.deepEqual(calls.at(-1)?.input, [a.text, b.text]);
  }
  cache.entries[0]!.contentHash = "old";
  await writeFile(path, JSON.stringify(cache));
  await run();
  assert.deepEqual(calls.at(-1)?.input, [a.text]);
  for (const cfg of [{ ...ollama, model: "new" }, { ...ollama, model: "new", baseUrl: "http://127.0.0.1:11435" }]) {
    await run(cfg);
    assert.deepEqual(calls.at(-1)?.input, [a.text, b.text]);
  }
});

test("远程默认不发请求，显式同意才使用 HTTPS OpenAI 接口并按 index 排序", async t => {
  const { store } = await sample(t);
  const calls = fake(t);
  for (const cfg of [remote, { ...ollama, enabled: false }, { ...remote, allowRemote: true, baseUrl: "http://example.invalid" },
    { ...ollama, baseUrl: "https://example.invalid" }, { ...ollama, baseUrl: "invalid" }]) {
    assert.deepEqual(await recall(store, "爬山", 5, cfg), []);
  }
  assert.equal(calls.length, 0);
  const hits = await recall(store, "爬山", 5, { ...remote, allowRemote: true });
  assert.deepEqual(hits.map(m => m.id), ["b"]);
  assert.equal(calls[0]?.url, "https://example.invalid/v1/embeddings");
  assert.equal(calls[0]?.redirect, "error");
});

test("断线时返回本地结果并记录缺口，服务恢复后补齐", async t => {
  const { store, path } = await sample(t);
  const run = () => recall(store, "海洋", 5, ollama);
  const failing = t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  assert.deepEqual(await run(), await recall(store, "海洋"));
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).pending, ["a", "b"]);
  failing.mock.restore();
  const calls = fake(t);
  await run();
  assert.deepEqual(calls[1]?.input, [a.text, b.text]);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).pending, []);
});

test("空向量、异常维度、坏 JSON 和 HTTP 错误都回到 BM25", async t => {
  const { store } = await sample(t);
  const local = await recall(store, "摄影");
  for (const response of [Response.json({ embeddings: [[0, 0]] }), Response.json({ embeddings: [[1]] }),
    new Response("broken"), new Response("", { status: 503 })]) {
    const f = t.mock.method(globalThis, "fetch", async () => response);
    assert.deepEqual(await recall(store, "摄影", 5, { ...ollama, dimensions: 2 }), local);
    f.mock.restore();
  }
});

test("只读库语义搜索不写缓存，关闭档案时连查询也不发送", async t => {
  const { open, dir } = await sample(t);
  const calls = fake(t);
  const ro = open({ enabled: true, archive: "main" });
  assert.equal((await recall(ro, "hike", 1, ollama))[0]?.id, "b");
  assert.deepEqual(await readdir(dir), ["archive.jsonl"]);
  assert.equal(calls.length, 2);
  assert.deepEqual(await recall(open({ enabled: true, archive: null }), "hike", 1, ollama), []);
  assert.equal(calls.length, 2);
});

test("已经开始的语义请求无法把刚删除的记录写回缓存或结果", async t => {
  const { store, dir } = await sample(t);
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++count === 1) return Response.json({ embeddings: [[1, 0]] });
    await store.deleteMemory("b");
    return Response.json({ embeddings: [[0, 1], [1, 0]] });
  });
  assert.deepEqual(await recall(store, "hiking", 5, ollama), []);
  assert.equal(count, 2);
  assert.deepEqual(await readdir(dir), ["archive.jsonl"]);
});

test("真实 3 秒共享截止时间，中止无响应的模型，忽略不理会 abort 的提供方", async t => {
  const { store } = await sample(t);
  let aborted = false;
  let count = 0;
  t.mock.method(globalThis, "fetch", async (_url: URL, opts: RequestInit) => {
    if (++count === 1) {
      await new Promise(resolve => setTimeout(resolve, 700));
      return Response.json({ embeddings: [[1, 0]] });
    }
    opts.signal!.addEventListener("abort", () => { aborted = true; });
    return new Promise<Response>(() => {});
  });
  const start = performance.now();
  const result = await recall(store, "hiking", 5, ollama);
  const ms = performance.now() - start;
  assert.ok(ms >= 2950 && ms < 3650, String(ms));
  assert.ok(aborted);
  assert.deepEqual(result, await recall(store, "hiking"));
});
