// 真实 DSH 模块 + 内存会话 + 固定模型回包。所有工作区、设置和记忆均为临时数据。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const desktop = join(process.env.LOCALAPPDATA ?? "", "Programs/DeepSeek Harness");
const archive = join(desktop, "resources/app.asar");
if (!process.env.DSH_MODULE_ROOT && process.platform === "win32" && existsSync(archive)) {
  const child = spawnSync(join(desktop, "DeepSeek Harness.exe"), process.argv.slice(1), {
    stdio: "inherit", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DSH_MODULE_ROOT: join(archive, "dsh") },
  });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}

const base = fileURLToPath(new URL("../", import.meta.url));
const manifest = async dir => JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
const { name, version } = await manifest(base);
const release = process.argv.includes("--release");
const dir = release ? join(base, "release", name + "-" + version) : base;
const bundle = await import(pathToFileURL(join(dir, "dist/src/index.js")).href);
const dsh = resolve(process.env.DSH_MODULE_ROOT || join(desktop, "resources/app/dsh"), "package.json");
const requireDsh = createRequire(dsh);
const host = name => import(pathToFileURL(requireDsh.resolve("@deepseek-ai/" + name)).href);
const boot = await host("dsh-app-boot");
const { Context } = await host("cordis");
const { ArraySessionData, SessionDataService } = await host("dsh-session-data");
const { Session, SessionStore } = await host("dsh-session-store");
const { buildSessionHeader } = await host("dsh-session");
const { SystemPrompt, renderPrompt } = await host("dsh-system-prompt");
const { AgentRegistry, emitAgentEvent } = await host("dsh-agent");
const { LlmRuntime, createUserMessage } = await host("dsh-llm");
const { createScope } = await host("dsh-scope");

const root = new Context();
const cleanup = [];
async function load(plugin, config = {}) {
  const fiber = root.plugin(plugin, config);
  cleanup.unshift(() => fiber.dispose());
  await fiber;
}
async function open(id, cwd, parentSession) {
  const header = buildSessionHeader(id, { cwd, parentSession });
  const data = new ArraySessionData({ header, events: [], inheritedEventCount: 0 }, root.sessionData);
  const agent = { id, session: Session.fromData(data, { mode: "create" }), status: "idle" };
  const scope = createScope(root, agent);
  agent.ctx = scope.ctx;
  cleanup.push(root.agents.enter(agent), () => scope.dispose());
  await root.agents.announce(agent, "startup");
  return agent;
}
const prompt = async agent => renderPrompt(await root.systemPrompt.assemble({ agent, scope: agent, session: agent.session }));
const recall = async agent => JSON.stringify(await root.tools.execute({
  agent, signal: new AbortController().signal,
  calls: [{ type: "tool-call", name: "recall_memory", id: agent.id, arguments: JSON.stringify({ query: "远航" }) }],
}));
let endpoint;
async function api(action, cwd, options = {}) {
  const response = await endpoint.fetch(new Request("https://local.invalid" + endpoint.path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, cwd, ...options }),
  }));
  assert.equal(response.status, 200, action);
  if (action !== "mode") return response.json();
}

const scratch = join(base, ".scratch");
await mkdir(scratch, { recursive: true });
const lab = await realpath(await mkdtemp(join(scratch, "dsh-")));
try {
  const pkg = await manifest(dir);
  assert.equal(pkg.version, version);
  assert.equal(boot.evaluatePluginCompatibility(pkg), undefined, "DSH rejected engines.dsh");
  console.log("DSH", boot.getDshRuntimeVersion(), name, version, release ? "release" : "dist");
  if (release) {
    const profile = join(lab, "profile");
    await cp(dir, join(profile, "node_modules", name), { recursive: true });
    await writeFile(join(profile, "package.json"), JSON.stringify({ dsh: { profile: { bundles: [name] } } }));
    const loaded = boot.loadProfileDirectory("dsh", profile, dsh);
    assert.deepEqual(loaded.skippedBundles, []);
    assert.equal(loaded.layers[0].patches[0].insert[0].name, name);
  }
  for (const plugin of [
    SessionDataService, SessionStore, (await host("dsh-session-projection")).SessionProjectionRegistry,
    SystemPrompt, (await host("dsh-tools")).ToolRuntime, await host("dsh-tool-registry-native"),
    AgentRegistry, LlmRuntime,
  ]) await load(plugin);
  const spaces = ["A", "B"].map(title => ({ title, path: join(lab, title) }));
  for (const space of spaces) await mkdir(space.path);
  const [a, b] = spaces.map(space => space.path);
  root.provide("workspaceRegistry", { list: () => spaces });
  root.provide("connection", { fetch: { register(route) { endpoint = route; } } });
  const rows = [
    { layer: "profile", text: "用户不喜欢很甜的饮料" },
    { layer: "recent", text: "灯塔海报这版先看小样" },
    { layer: "archive", text: "远航用黑白底稿" },
  ];
  const requests = [];
  cleanup.push(root.llm.registerAdapter(["offline"], {
    providerInfo: id => ({ id, name: "Offline fixture" }),
    providerRetryPolicy: () => undefined,
    prepareCall: (provider, id) => ({
      model: { provider, id, name: "Test" },
      async *stream(request) {
        requests.push(request);
        yield { type: "text-delta", index: 0, text: JSON.stringify(rows) };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    }),
  }));
  const fullIdle = process.argv.includes("--idle");
  await load(bundle, { dataDir: join(lab, "data"), ...(fullIdle ? {} : {idleMs:1000}) });
  assert.deepEqual((await api("list")).map(s => s.path).sort(), [a, b]);
  const first = await open("first", a);
  const frozen = await prompt(first);
  const config = { provider: "offline", model: "fixture" };
  const text = "我不喜欢很甜的饮料。灯塔海报这版先看小样。远航用黑白底稿。";
  first.session.append("request/header", { header: { config }, reason: "initial" });
  first.session.append("user/message", createUserMessage({
    content: [{ type: "text", text }], source: { kind: "user" },
  }), { surfaceOp: "append" });
  emitAgentEvent(root, first, "agent/status", { status: "idle" });
  const start = performance.now();
  await wait(fullIdle ? 43_000 : 500);
  assert.equal(requests.length, 0, "空闲时间未到就调用了模型");
  let saved;
  do {
    await wait(100);
    saved = await api("read", a);
  } while (!saved.archive.length && performance.now() - start < (fullIdle ? 55_000 : 6000));
  assert.equal(requests.length, 1);
  console.log("空闲到提交", Math.round(performance.now()-start), "ms，模型请求", requests.length);
  assert.match(JSON.stringify(requests[0].messages), /我不喜欢很甜的饮料/);
  assert.equal(saved.mode, "profile");
  for (const row of rows) assert.deepEqual(saved[row.layer].map(r => r.text), [row.text]);
  assert.equal(await prompt(first), frozen);

  const next = await open("next", a);
  const context = await prompt(next);
  assert.match(context, /不喜欢很甜的饮料/);
  assert.match(context, /灯塔海报/);
  assert.doesNotMatch(context, /远航/);
  assert.match(await recall(next), /远航用黑白底稿/);
  const other = await open("other", b);
  const shared = await prompt(other);
  assert.match(shared, /不喜欢很甜的饮料/);
  assert.doesNotMatch(shared, /灯塔海报|远航/);
  assert.doesNotMatch(await recall(other), /黑白底稿/);
  assert.equal(root.tools.get("recall_memory", await open("child", a, "next")), undefined);

  await api("mode", a, { version: saved.version, mode: "off" });
  for (const agent of [next, await open("disabled", a)]) {
    assert.doesNotMatch(await prompt(agent), /很甜的饮料|灯塔海报|远航/);
    assert.equal(root.tools.get("recall_memory", agent), undefined);
  }
  assert.equal(requests.length, 1);
  console.log("通过：真实会话追加、空闲整理、背景冻结、跨区隔离、查档、子会话、关闭记忆");
} finally {
  try {
    for (const dispose of cleanup) await dispose();
  } finally {
    await rm(lab, { recursive: true, force: true });
  }
}
