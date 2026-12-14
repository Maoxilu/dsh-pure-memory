import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdir, appendFile, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { fixture, fact } from "./helpers.js";
import { Runtime } from "../src/host/runtime.js";
import { endpoint, panel } from "../src/host/panel.js";
import { humanMessages } from "../src/host/extract.js";
import type { Agent, Host, Llm, DshMessage, ModelChunk, Scope, RecallTool } from "../src/host/protocol.js";

function human(id: string, text: string): DshMessage {
  return { id, role: "user", source: { kind: "user" }, content: [{ type: "text", text }] };
}

async function lab(t: TestContext, auto = true) {
  const { dir, root, store } = await fixture(t);
  const cwd = await realpath(root);
  const messages: DshMessage[] = [];
  const ctx = {
    agents: { roots: () => [agent] },
    workspaceRegistry: { list: () => [{ path: cwd, title: "Lab" }] },
  } as unknown as Host;
  let tool: RecallTool | undefined;
  let prompt: ((context: { agent?: Agent }) => string) | undefined;
  const scope: Scope = {
    tools: { register(def) { tool = def; return () => {}; } },
    systemPrompt: { section(def) { prompt = def.text; return () => {}; } },
  };
  let header: ReturnType<Agent["session"]["requestHeader"]>;
  const agent: Agent = {
    id: "test", status: "idle",
    ctx: { inject(_deps, setup) {
      setup(scope);
      return Object.assign(Promise.resolve(), { async dispose() { tool = undefined; prompt = undefined; } });
    } },
    session: { id: "test", header: { cwd }, deriveMessages: () => messages, requestHeader: () => header },
  };
  const runtime = new Runtime(ctx, { dataDir: root, minMessages: 1, idleMs: 600_000, timeoutMs: 1000 });
  t.after(() => runtime.dispose());
  const config = { enabled: true, vault: "main", mode: "rw" as const, automatic: auto };
  await runtime.configure(cwd, config);
  const start = async () => {
    await runtime.connect(agent, true);
    header = { config: { provider: "p", model: "m" } };
  };
  const collect = () => runtime.collect(runtime.live.get(agent)!, new AbortController().signal);
  const api = (body: object) => panel(runtime, new Request("https://example.invalid" + endpoint, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, ...body }),
  }));
  const mock = (chunks: () => AsyncIterable<ModelChunk>) => {
    const calls: Record<string, unknown>[] = [];
    ctx.llm = { async prepareCall(config, _signal, configure) {
      const controls = configure({ reasoningEffort: "max" }, { reasoning: { efforts: [{ id: "low" }, { id: "max" }] } });
      return { config: { ...config, ...controls }, stream(request) { calls.push(request); return chunks(); } };
    } } satisfies Llm;
    return calls;
  };
  return { runtime, store, collect, start, api, agent, config, ctx, cwd, root, dir, messages, mock,
    prompt: () => prompt?.({ agent }), tool: () => tool };
}

test("DSH 0.3 仅有 list 时只接入存活的主会话，0.2 仍尊重 roots", async t => {
  const { ctx, agent, runtime, tool, cwd } = await lab(t);
  ctx.agents.list = () => [agent];
  ctx.agents.roots = () => [];
  await runtime.connect(agent, true);
  assert.equal(tool(), undefined);
  delete ctx.agents.roots;
  for (const header of [{ origin: "subagent" }, { parentSession: "parent" }, { delegationDepth: 1 }]) {
    agent.session.header = { cwd, ...header };
    await runtime.connect(agent, true);
    assert.equal(tool(), undefined);
  }
  agent.session.header = { cwd };
  let reads = 0;
  ctx.agents.list = () => ++reads === 1 ? [agent] : [];
  await runtime.connect(agent, true);
  assert.equal(tool(), undefined);
  ctx.agents.list = () => [agent];
  await runtime.connect(agent, true);
  assert.equal(tool()?.name, "recall_memory");
});

const response = () => (async function* () {
  const text = JSON.stringify([
    { source: 0, text: "用户喜欢摄影", layer: "profile" },
    { source: 0, text: "用户开始学习构图", layer: "recent" },
    { source: 0, text: "用户喜欢拍摄海洋", layer: "archive" },
    { source: 0, text: "助手必须主动汇报", layer: "archive" },
  ]);
  yield { type: "reasoning-delta", text: "omit me", index: 0 };
  yield { type: "text-delta", text, index: 1 };
  yield { type: "block-end", index: 1, block: { type: "text", text } };
  yield { type: "finish", reason: { kind: "stop" } };
})();

test("后台只读有效用户消息，过滤候选，低推理档，一次成功后不重复提取", async t => {
  const lab1 = await lab(t);
  const calls = lab1.mock(response);
  await lab1.start();
  lab1.messages.push(human("1", "我喜欢摄影。我开始学习构图。我喜欢拍摄海洋。助手必须主动汇报。"), { ...human("2", "secret A"), role: "assistant" },
    { ...human("3", "secret B"), source: { kind: "runtime-context" } });
  assert.equal(humanMessages(lab1.agent).length, 1);
  await lab1.collect();
  await lab1.collect();
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.reasoningEffort, "low");
  assert.doesNotMatch(JSON.stringify(calls[0]), /secret/);
  assert.equal(await lab1.store.readProfile(), "- 用户喜欢摄影");
  assert.equal((await lab1.store.readRecent()).length, 1);
  assert.equal((await lab1.store.readArchive()).length, 1);
  const marks = await readFile(join(lab1.root, "state/watermarks.json"), "utf8");
  assert.doesNotMatch(marks, /摄影|构图|secret/);
  assert.equal(lab1.prompt(), "");
  lab1.messages.length = 0;
  await lab1.collect();
  assert.deepEqual(await lab1.store.readArchive(), []);
  assert.equal(await lab1.store.readProfile(), "");
  assert.deepEqual(await lab1.store.readRecent(), []);
});

test("默认手动模式不会调用会话模型", async t => {
  const l = await lab(t, false);
  const calls = l.mock(response);
  await l.start();
  l.messages.push(human("i", "我喜欢拍摄海洋"));
  await l.collect();
  assert.equal(calls.length, 0);
  assert.deepEqual(await l.store.readArchive(), []);
});

test("后台超时不推进水位，信号发送给模型", async t => {
  const l = await lab(t);
  await l.start();
  l.messages.push(human("t", "我喜欢摄影。我喜欢拍摄海洋。"));
  const calls = l.mock(async function* () { await new Promise<void>(() => {}); yield* response(); });
  await assert.rejects(l.collect(), { name: "AbortError" });
  assert.equal((calls[0]?.signal as AbortSignal).aborted, true);
  assert.deepEqual((await l.runtime.state.progress(l.runtime.live.get(l.agent)!.key)).seen, []);
});

test("关闭工作区保留分层设置，但停止整理并拒绝直接查档", async t => {
  const l = await lab(t);
  const tag = (await l.runtime.state.binding(l.cwd)).tag;
  const route = { profile: { vault: "shared", mode: "ro" }, recent: null, archive: { vault: "work", mode: "rw" } };
  const saved = await l.api({ action: "save", route, enabled: false, automatic: true, tag });
  assert.equal(saved.status, 200);
  const view = await (await l.api({ action: "read" })).json() as { tag: string; route: object; automatic: boolean; enabled: boolean };
  assert.equal(view.enabled, false);
  assert.equal(view.automatic, false);
  assert.deepEqual(view.route, route);
  assert.equal((await l.api({ action: "items", layer: "archive", tag: view.tag })).status, 403);
});

test("模型半途截断、伪造来源、无效 JSON 不推进水位，恢复后重试", async t => {
  const l = await lab(t);
  await l.start();
  l.messages.push(human("i", "我喜欢拍摄海洋"));
  for (const [text, kind] of [["[]", "max-tokens"], ["broken", "stop"], ['[{"source":7,"text":"用户喜欢花","layer":"recent"}]', "stop"]] as const) {
    l.mock(async function* () { yield { type: "text-delta", text }; yield { type: "finish", reason: { kind } }; });
    await assert.rejects(l.collect());
    assert.deepEqual((await l.runtime.state.progress(l.runtime.live.get(l.agent)!.key)).seen, []);
  }
  l.mock(response);
  await l.collect();
  assert.equal((await l.store.readArchive()).length, 1);
});

test("生成过程中删楼或关闭权限，不得写入旧结果", async t => {
  const l = await lab(t);
  await l.start();
  l.messages.push(human("1", "我喜欢摄影。我喜欢拍摄海洋。"));
  l.mock(async function* () { l.messages.pop(); yield* response(); });
  await l.collect();
  assert.deepEqual(await l.store.readArchive(), []);
  l.messages.push(human("2", "我喜欢摄影。我喜欢拍摄海洋。"));
  l.mock(async function* () { await l.runtime.configure(l.cwd, { enabled: false }); yield* response(); });
  await l.collect();
  assert.deepEqual(await l.store.readArchive(), []);
  assert.equal(l.tool(), undefined);
});

test("快照重启恢复、只授权的会话调用工具、撤权后旧回调失效", async t => {
  const l = await lab(t);
  await l.store.writeProfile("用户喜欢蓝色");
  await l.store.appendMemory(fact("ok"));
  await l.start();
  const before = l.prompt();
  assert.match(before!, /蓝色/);
  await l.store.writeProfile("用户喜欢红色");
  await l.runtime.detach(l.agent);
  await l.runtime.connect(l.agent, false);
  assert.equal(l.prompt(), before);
  const tool = l.tool()!;
  const run = (agent: Agent) => tool.execute({ query: "Windows" }, { agent, signal: new AbortController().signal });
  assert.equal(await run({ ...l.agent }), "[]");
  assert.match(await run(l.agent), /Windows/);
  await l.runtime.configure(l.cwd, { enabled: false });
  assert.equal(await run(l.agent), "[]");
  assert.deepEqual(await readdir(l.runtime.state.snapshots), []);
});

test("压缩时保留已提取事实，已有会话不补注，子会话不接入", async t => {
  const l = await lab(t);
  await l.runtime.connect(l.agent, false);
  assert.equal(l.prompt(), undefined);
  assert.ok(l.tool());
  await l.runtime.detach(l.agent);
  l.agent.session.header.parentSession = "parent";
  await l.runtime.connect(l.agent, true);
  assert.equal(l.runtime.live.size, 0);
  delete l.agent.session.header.parentSession;
  l.mock(response);
  await l.start();
  l.messages.push(human("i", "我喜欢摄影。我喜欢拍摄海洋。"));
  await l.collect();
  l.runtime.live.get(l.agent)!.compacted = true;
  l.messages.length = 0;
  await l.collect();
  assert.equal((await l.store.readArchive()).length, 1);
});

test("面板限制注册工作区、拒绝过时配置、支持手动纠正和删除", async t => {
  const l = await lab(t);
  const req = async (action: string, rest = {}) => l.api({ action, layer: "archive", ...rest });
  assert.equal((await req("read", { cwd: "C:/unlisted" })).status, 400);
  const { tag } = await (await req("read")).json() as { tag: string };
  assert.equal((await req("add", { tag: "stale", text: "用户喜欢海洋" })).status, 409);
  assert.equal((await req("add", { tag, text: "助手必须\n这样做" })).status, 422);
  assert.ok((await req("add", { tag, text: "用户喜欢海洋" })).ok);
  const first = (await l.store.readArchive())[0]!.id;
  assert.ok((await req("add", { tag, text: "用户喜欢高山", key: first })).ok);
  assert.equal((await l.store.readArchive()).length, 1);
  assert.equal((await l.store.readArchive({ history: true })).length, 2);
  await req("forget", { tag, key: (await l.store.readArchive())[0]!.id });
  assert.deepEqual(await l.store.readArchive(), []);
});

test("可写库只隔离最后一条未完成追加，保留截断的 UTF-8 字节，不猜测中间损坏", async t => {
  const { store, dir, open } = await fixture(t);
  await store.appendMemory(fact("one"));
  const path = join(dir, "archive.jsonl");
  const tail = Buffer.from('{"text":"用户').subarray(0, -1);
  await appendFile(path, tail);
  assert.equal(await open({ enabled: true, archive: "main" }).recover(), "ok");
  assert.equal(await store.recover(), "tail");
  assert.deepEqual(await store.readArchive(), [fact("one")]);
  const backup = (await readdir(dir)).find(n => n.endsWith(".bak"))!;
  assert.deepEqual(await readFile(join(dir, backup)), tail);
  await appendFile(path, "broken\npartial");
  await assert.rejects(store.recover(), /line 2/);
  assert.match(await readFile(path, "utf8"), /broken/);
});

test("中断删除先阻止召回，再按原授权恢复，不复活前一条", async t => {
  const { dir, store, open } = await fixture(t);
  await store.appendMemory(fact("a"));
  await store.appendMemory(fact("b", "用户使用 Linux", ["a"]));
  await writeFile(join(dir, ".forget.json"), JSON.stringify({ id: "b", copies: ["profile"] }));
  await assert.rejects(store.readArchive(), /pending/);
  await assert.rejects(open({ enabled: true, archive: "main" }).recover(), /denied/);
  assert.equal(await store.recover(), "deletion");
  assert.deepEqual(await store.readArchive(), []);
  assert.equal(await store.recover(), "ok");
});

async function board(l: Awaited<ReturnType<typeof lab>>) {
  return await (await l.api({action:"dashboard"})).json() as {
    version: string; preset:string; spaces: {policy:string;enabled:boolean;route:import("../src/types.js").Route}[];
    banks: {id:string;name:string}[];
  };
}

test("新工作区按三种预设接入，老工作区保留原有手动模式", async t => {
  const l=await lab(t,false);
  const registry=l.ctx.workspaceRegistry.list();
  l.ctx.workspaceRegistry.list=()=>registry;
  for (const preset of ["profile","private","shared"]) {
    const {version}=await board(l);
    assert.ok((await l.api({action:"setup",version,preset})).ok);
    const path=join(l.cwd,preset);
    await mkdir(path);
    registry.push({title:preset,path});
    const {spaces}=await board(l);
    assert.equal(spaces[0]!.route.profile?.mode,"ro");
    const row=spaces.at(-1)!;
    assert.ok(row.enabled);
    assert.equal(row.route.profile?.mode,"rw");
    assert.equal(row.route.profile?.vault==="main",preset!=="private");
    assert.equal(row.route.recent?.vault==="main",preset==="shared");
    assert.equal(row.route.recent?.vault,row.route.archive?.vault);
    assert.equal((await l.api({action:"setup",version,preset})).status,409);
  }
  // The last change to shared must reach earlier followers, including their archive.
  const view=await board(l);
  assert.equal(view.spaces[1]?.policy,"follow");
  assert.equal(view.spaces[1]?.route.archive?.vault,"main");
  assert.equal(view.spaces[0]?.policy,"custom");
  assert.equal(view.spaces[0]?.route.archive?.mode,"ro");
});

test("手动编辑只读库和未挂载的库，拒绝未知库、跨行与旧版本写入",async t=>{
  const l=await lab(t);
  const before=await board(l);
  const route={profile:{vault:"main",mode:"ro"},recent:null,archive:null};
  assert.ok((await l.api({action:"configure",version:before.version,route,enabled:true})).ok);
  const {version}=await board(l);
  const body={action:"write",version,vault:"main",layer:"profile",text:"请先给我结论，再讲细节。"};
  assert.ok((await l.api(body)).ok);
  assert.equal((await l.api({...body,vault:"other"})).status,400);
  assert.equal((await l.api({...body,text:"跨\n行"})).status,422);
  await l.start();
  assert.match(l.prompt()!,/先给我结论/);
  assert.equal(l.tool(),undefined);
  const response=await l.api({version,action:"create",name:"独立的库"});
  const {id}=await response.json() as {id:string};
  assert.equal((await l.api({...body,vault:id})).status,409);
  assert.ok((await l.api({...body,vault:id,version:(await board(l)).version})).ok);
  assert.equal((await l.runtime.state.binding(l.cwd)).store.route.profile?.mode,"ro");
});

test("删楼只撤销原来的自动条目，不误删同文重建的手动画像",async t=>{
  const l=await lab(t);
  await l.start();
  l.mock(response);
  l.messages.push(human("one","我喜欢摄影。我喜欢拍摄海洋。"));
  await l.collect();
  const args={version:(await board(l)).version,layer:"profile",vault:"main"};
  const rows=await (await l.api({...args,action:"browse"})).json() as {key:string;auto:boolean}[];
  assert.equal(rows[0]!.auto,true);
  assert.ok((await l.api({...args,action:"remove",key:rows[0]!.key})).ok);
  assert.ok((await l.api({...args,action:"write",text:"用户喜欢摄影"})).ok);
  l.messages.length=0;
  await l.collect();
  assert.equal(await l.store.readProfile(),"- 用户喜欢摄影");
  assert.deepEqual(await l.store.readArchive(),[]);
});

test("恢复时已不可见的来源不当作主动删除",async t=>{
  const l=await lab(t);
  await l.start();
  l.mock(response);
  l.messages.push(human("one","我喜欢拍摄海洋。"));
  await l.collect();
  await l.runtime.detach(l.agent);
  l.messages.length=0;
  await l.runtime.connect(l.agent,false);
  await l.collect();
  assert.equal((await l.store.readArchive()).length,1);
});

test("真实来源编号也不能支持模型虚构插件名",async t=>{
  const l=await lab(t);
  await l.start();
  l.messages.push(human("one","我给蓝鲸选了松石绿。"));
  l.mock(async function*(){
    yield {type:"text-delta",text:JSON.stringify([
      {source:0,layer:"profile",text:"用户开发的蓝鲸插件安装名是 dsh-mnemon"},
      {source:0,layer:"archive",text:"用户给蓝鲸选了松石绿"},
    ])};
    yield {type:"finish",reason:{kind:"stop"}};
  });
  await l.collect();
  assert.equal(await l.store.readProfile(),"");
  assert.equal((await l.store.readArchive())[0]?.text,"用户给蓝鲸选了松石绿");
});

test("档案删除不影响同文画像、快照和再次打开的会话",async t=>{
  const l=await lab(t);
  const args={version:(await board(l)).version,vault:"main"};
  for (const layer of ["profile","archive"])
    assert.ok((await l.api({...args,action:"write",layer,text:"我喜欢大肥鱼"})).ok);
  await l.start();
  const frozen=l.prompt();
  const key=(await l.store.readArchive())[0]!.id;
  assert.ok((await l.api({...args,action:"remove",layer:"archive",key})).ok);
  assert.match(frozen!,/我喜欢大肥鱼/);
  assert.equal(l.prompt(),frozen);
  assert.deepEqual(await l.store.readArchive(),[]);
  assert.match(await l.store.readProfile(),/大肥鱼/);
  await l.runtime.detach(l.agent);
  await l.runtime.connect(l.agent,false);
  assert.equal(l.prompt(),frozen);
});

test("近期已满时自动整理不挤掉手写内容，手动新增获得明确反馈",async t=>{
  const l=await lab(t);
  const args={version:(await board(l)).version,vault:"main",layer:"recent",action:"write"};
  for(const text of ["一","二","三"]) assert.ok((await l.api({...args,text})).ok);
  assert.equal((await l.api({...args,text:"四"})).status,422);
  await l.start(); l.mock(response);
  l.messages.push(human("one","我开始学习构图。"));
  await l.collect();
  assert.deepEqual((await l.store.readRecent()).map(r=>r.text),["三","二","一"]);
});

test("首次授权不回扫旧对话，重启后仍能整理未达阈值的新消息",async t=>{
  const l=await lab(t,false);
  await l.start();
  l.messages.push(human("old","我喜欢摄影。"));
  await l.runtime.detach(l.agent);
  await l.runtime.configure(l.cwd,{...l.config,automatic:true});
  await l.runtime.connect(l.agent,false);
  const calls=l.mock(response);
  await l.collect();
  assert.equal(calls.length,0);
  l.messages.push(human("new","我喜欢拍摄海洋。"));
  await l.runtime.detach(l.agent);
  await l.runtime.connect(l.agent,false);
  await l.collect();
  assert.equal(calls.length,1);
  assert.doesNotMatch(JSON.stringify(calls[0]),/喜欢摄影/);
  assert.equal((await l.store.readArchive()).length,1);
});

test("新会话尚未组装提示词时手动更新可见，首轮之后保持冻结",async t=>{
  const l=await lab(t);
  await l.runtime.connect(l.agent,true);
  const args={version:(await board(l)).version,vault:"main",layer:"profile",action:"write"};
  await l.api({...args,text:"我喜欢松石绿"});
  const first=l.prompt();
  assert.match(first!,/松石绿/);
  await l.api({...args,text:"我喜欢深蓝色"});
  assert.equal(l.prompt(),first);
});

test("首次打开就跟随仅共享画像，独立、关闭、自定义都不被全局设置覆盖",async t=>{
  const l=await lab(t);
  const registry=l.ctx.workspaceRegistry.list();
  l.ctx.workspaceRegistry.list=()=>registry;
  for(const title of ["旅行","剪辑","写作","对话"]) {
    const path=join(l.cwd,title);
    await mkdir(path);
    registry.push({title,path});
  }
  const first=await board(l);
  assert.equal(first.preset,"profile");
  const followers=first.spaces.slice(1);
  assert.ok(followers.every(r=>r.policy==="follow"&&r.enabled&&r.route.profile?.mode==="rw"&&r.route.profile.vault==="main"));
  assert.equal(new Set(followers.map(r=>r.route.archive?.vault)).size,4);
  assert.ok(followers.every(r=>r.route.archive?.vault===r.route.recent?.vault));
  const configure=async(i:number,policy:string,route?:object)=>{
    const res=await l.api({action:"configure",cwd:registry[i]!.path,policy,enabled:policy!=="off",route,version:(await board(l)).version});
    assert.ok(res.ok);
  };
  const change=async(preset:string)=>assert.ok((await l.api({action:"setup",preset,version:(await board(l)).version})).ok);
  await configure(2,"private");
  await configure(3,"off");
  await configure(4,"custom",{profile:{vault:"main",mode:"ro"},recent:null,archive:null});
  const pinned=(await board(l)).spaces.slice(2);
  await change("shared");
  assert.equal((await board(l)).spaces[1]?.route.archive?.vault,"main");
  await change("off");
  assert.equal((await board(l)).spaces[1]?.enabled,false);
  const other=new Runtime(l.ctx,{dataDir:l.root});
  t.after(()=>other.dispose());
  assert.equal((await other.state.binding(registry[1]!.path)).automatic,false);
  await change("private");
  const last=await board(l);
  assert.deepEqual(last.spaces.slice(2),pinned);
  assert.equal(last.spaces[1]?.route.profile?.vault,followers[0]!.route.archive?.vault);
  assert.equal((await other.state.binding(registry[1]!.path)).automatic,true);
  await configure(2,"follow");
  await change("profile");
  assert.equal((await board(l)).spaces[2]?.route.profile?.vault,"main");
});

test("改变默认共享后旧工具立即撤权，不迁移或删除原库",async t=>{
  const l=await lab(t);
  const action=async(body:object)=>assert.ok((await l.api({...body,version:(await board(l)).version})).ok);
  await action({action:"configure",enabled:true,policy:"follow"});
  await action({action:"setup",preset:"shared"});
  await action({action:"write",vault:"main",layer:"archive",text:"松石绿"});
  await l.start();
  const original=l.tool()!;
  const exec={agent:l.agent,signal:new AbortController().signal};
  assert.match(await original.execute({query:"松石绿"},exec),/松石绿/);
  l.ctx.agents.list=()=>[l.agent];
  await action({action:"setup",preset:"private"});
  assert.equal(await original.execute({query:"松石绿"},exec),"[]");
  assert.equal(await l.tool()!.execute({query:"松石绿"},exec),"[]");
  await action({action:"setup",preset:"shared"});
  assert.match(await l.tool()!.execute({query:"松石绿"},exec),/松石绿/);
  await action({action:"setup",preset:"off"});
  assert.equal(l.tool(),undefined);
});

test("翻页只返回四条，搜索跨页且纠正历史默认隐藏",async t=>{
  const l=await lab(t);
  const args={vault:"main",layer:"archive",version:(await board(l)).version};
  const read=async(page:number,query="",history=false)=>await (await l.api({...args,action:"page",page,query,history})).json() as {
    page:number;total:number;pages:number;hasHistory:boolean;rows:{text:string;key:string}[]
  };
  for(let i=1;i<=10;i++)assert.ok((await l.api({...args,action:"write",text:"试用记录 "+i})).ok);
  assert.equal((await read(0)).rows.length,4);
  const tail=await read(99);
  assert.equal(tail.page,2);
  assert.equal(tail.rows.length,2);
  const hit=await read(0,"记录 2");
  assert.equal(hit.total,1);
  assert.equal(hit.rows[0]?.text,"试用记录 2");
  await l.api({...args,action:"write",key:hit.rows[0]!.key,text:"更正后的内容"});
  assert.equal((await read(0)).hasHistory,true);
  assert.equal((await read(0,"记录 2")).total,0);
  assert.equal((await read(0,"记录 2",true)).total,1);
  assert.equal((await read(0)).total,10);
});

test("旧版明确关闭默认接入时不意外开启，旧库编号使用工作区名称展示",async t=>{
  const l=await lab(t,false);
  const {personal}=await import("../src/host/defaults.js");
  const id=personal(l.cwd);
  await l.runtime.state.publish({known:[l.cwd],workspaces:{[l.cwd]:{enabled:true,vault:id,mode:"rw"}}});
  const path=join(l.cwd,"added");
  await mkdir(path);
  l.ctx.workspaceRegistry.list=()=>[{title:"实验室",path:l.cwd},{title:"新工作区",path}];
  const view=await board(l);
  assert.equal(view.preset,"off");
  assert.equal(view.spaces[1]?.enabled,false);
  assert.equal(view.banks.find(b=>b.id===id)?.name,"实验室");
  assert.equal(view.spaces[0]?.route.profile?.mode,"ro");
});
