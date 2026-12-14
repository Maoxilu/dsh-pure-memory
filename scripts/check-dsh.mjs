/** Offline smoke test against installed DSH modules. No DSH profile, chat or provider is opened. */
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { cp, readFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const desktop = join(process.env.LOCALAPPDATA ?? "", "Programs/DeepSeek Harness");
const archive = join(desktop, "resources/app.asar");
// Only Electron's built-in Node can load modules from the packaged desktop runtime.
if (!process.env.DSH_MODULE_ROOT && process.platform === "win32" && existsSync(archive)) {
  const child = spawnSync(join(desktop, "DeepSeek Harness.exe"), process.argv.slice(1), {
    stdio: "inherit", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DSH_MODULE_ROOT: join(archive, "dsh") },
  });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}
const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const release = process.argv.includes("--release");
const packageDir = fileURLToPath(new URL(release ? "../release/dsh-pure-memory-" + manifest.version + "/" : "../", import.meta.url));
const bundle = await import(pathToFileURL(join(packageDir, "dist/src/index.js")).href);

const path = process.env.DSH_MODULE_ROOT || join(desktop, "resources/app/dsh");
const requireDsh = createRequire(resolve(path, "package.json"));
const host = name => import(pathToFileURL(requireDsh.resolve("@deepseek-ai/" + name)).href);
const { Context } = await host("cordis");
const { SystemPrompt, renderPrompt } = await host("dsh-system-prompt");
const { ToolRuntime } = await host("dsh-tools");
const { AgentRegistry, emitAgentEvent } = await host("dsh-agent");
const { LlmRuntime, createUserMessage } = await host("dsh-llm");
const { createScope } = await host("dsh-scope");
const modern = typeof AgentRegistry.prototype.roots !== "function";
const sessionModules = modern ? await Promise.all([
  host("dsh-session-data"), host("dsh-session-store"), host("dsh-session"),
]) : undefined;
const base = resolve(".scratch");
await mkdir(base, { recursive: true });
const cwd = await realpath(await mkdtemp(join(base, "dsh-test-")));
const root = new Context();
const leave = new Map();
let endpoint;
const disposers = [];
async function plugin(p, config = {}) {
  const fiber = root.plugin(p, config);
  disposers.unshift(() => fiber.dispose());
  await fiber;
  return fiber;
}
function newSession(id, parentSession) {
  if (!sessionModules) return { id, header: { cwd, parentSession }, requestHeader: () => undefined,
    deriveMessages: () => [] };
  const [{ ArraySessionData }, { Session }, { buildSessionHeader }] = sessionModules;
  const header = buildSessionHeader(id, { cwd, parentSession });
  const data = new ArraySessionData({ header, events: [], inheritedEventCount: 0 }, root.sessionData);
  return Session.fromData(data, { mode: "create" });
}
async function create(id, source = "startup", parentSession) {
  const agent = { id, session: newSession(id, parentSession), status: "idle" };
  const scope = createScope(root, agent);
  agent.ctx = scope.ctx;
  disposers.push(() => scope.dispose());
  const detach = root.agents.enter(agent);
  leave.set(agent, detach);
  disposers.push(detach);
  await root.agents.announce(agent, source);
  return agent;
}
const assemble = agent => root.systemPrompt.assemble({ agent, scope: agent, session: modern ? agent.session : undefined });
const render = async agent => renderPrompt(await assemble(agent));
async function api(action, rest = {}) {
  const response = await endpoint.fetch(new Request("https://local.invalid" + endpoint.path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd, action, ...rest }),
  }));
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  return result;
}
try {
  if (modern) {
    const boot = await host("dsh-app-boot");
    const pkg = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
    assert.equal(pkg.version, manifest.version);
    assert.equal(boot.evaluatePluginCompatibility(pkg), undefined, "DSH rejected engines.dsh");
    console.log("DSH", boot.getDshRuntimeVersion(), "plugin", pkg.version);
    if (release) {
      const profile = join(cwd, "profile");
      await cp(packageDir, join(profile, "node_modules", pkg.name), { recursive: true });
      await writeFile(join(profile, "package.json"), JSON.stringify({ dsh: { profile: { bundles: [pkg.name] } } }));
      const loaded = boot.loadProfileDirectory("dsh", profile, join(path, "package.json"));
      assert.deepEqual(loaded.skippedBundles, []);
      assert.equal(loaded.layers[0].patches[0].insert[0].name, pkg.name);
    }
    await plugin(sessionModules[0].SessionDataService);
    await plugin((await host("dsh-session-projection")).SessionProjectionRegistry);
  }
  await plugin(SystemPrompt);
  await plugin(ToolRuntime);
  if (modern) await plugin(await host("dsh-tool-registry-native"));
  await plugin(AgentRegistry);
  await plugin(LlmRuntime);
  root.provide("workspaceRegistry", { list: () => [{ title: "Offline lab", path: cwd }] });
  const requests = [];
  const unregister = root.llm.registerAdapter(["offline"], {
    providerInfo: id => ({ id, name: "Offline fixture" }),
    providerRetryPolicy: () => undefined,
    prepareCall: (provider, id) => ({
      model: { provider, id, name: "Test", reasoning: {
        efforts: [{ id: "low", name: "Low" }, { id: "max", name: "Max" }], defaultEffort: "max",
      } },
      async *stream(request) {
        requests.push(request);
        const text = JSON.stringify([{ layer: "recent", source: 0, text: "用户在学习构图" }]);
        yield { type: "text-delta", index: 0, text };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    }),
  });
  disposers.push(unregister);
  root.provide("connection", { fetch: { register(route) { endpoint = route; } } });
  const live = await plugin(bundle, { dataDir: join(cwd, "data"), minMessages: 1, idleMs: 1000 });
  assert.ok(endpoint, "Plugin did not register the settings endpoint");
  const before = await create("before");
  assert.ok(root.tools.get("recall_memory", before), "Fresh workspaces should follow the profile preset");
  const { version } = await api("dashboard");
  await api("setup", {version, preset:"profile"});
  await api("configure", {version:(await api("dashboard")).version, enabled:true});
  const view = await api("dashboard");
  const { tag } = await api("read");
  const write = (layer,text) => api("write", {layer,text,version:view.version,vault:view.spaces[0].route[layer].vault});
  await write("profile","用户喜欢摄影");
  await write("archive","用户正在开发记忆插件");
  const a = await create("A");
  assert.match(await render(before), /摄影/);
  const first = await render(a);
  assert.match(first, /摄影/);
  assert.equal((await assemble(a)).tools[0].name, "recall_memory");
  const args = { query: "记忆插件" };
  const exec = { agent: a, signal: new AbortController().signal };
  const answer = await root.tools.execute(modern
    ? { ...exec, calls: [{ type: "tool-call", name: "recall_memory", id: "one", arguments: JSON.stringify(args) }] }
    : { ...exec, name: "recall_memory", callId: "one", arguments: args });
  assert.match(JSON.stringify(answer), /用户正在开发记忆插件/);
  await write("profile","用户喜欢跑步");
  assert.equal(await render(a), first);
  const bAgent = await create("B");
  assert.match(await render(bAgent), /跑步/);
  const child = await create("child", "startup", "A");
  // DSH 0.3 renders a built-in system prompt even without plugin sections.
  assert.doesNotMatch(await render(child), /摄影|跑步|背景资料/);
  assert.equal(root.tools.get("recall_memory", child), undefined);
  const work = await create("work");
  const question = createUserMessage({ content: [{ type: "text", text: "我在学习构图" }], source: { kind: "user" } });
  work.session.deriveMessages = () => [question];
  work.session.requestHeader = () => ({ config: { provider: "offline", model: "fixture", reasoningEffort: "max" } });
  emitAgentEvent(root, work, "agent/status", { status: "idle" });
  for (let i = 0; i < 30; i++) {
    if ((await api("items", { tag, layer: "recent" })).length) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(requests[0]?.reasoningEffort, "low");
  assert.equal((await api("items", { tag, layer: "recent" }))[0]?.text, "用户在学习构图");
  leave.get(a)();
  const resume = await create("A", "resume");
  assert.equal(await render(resume), first);
  await api("forget", { tag, layer: "profile", key: (await api("items", { tag, layer: "profile" }))[1].key });
  assert.doesNotMatch(await render(resume), /摄影|跑步|背景资料/);
  await live.dispose();
  assert.equal(root.tools.get("recall_memory", resume), undefined);
  console.log("PASS: Cordis, DSH agent lifecycle, scoped prompt + tool execution, frozen resume, child isolation, offline LLM extraction, deletion, teardown");
} finally {
  for (const dispose of disposers) await dispose();
  await rm(cwd, { recursive: true, force: true });
}
