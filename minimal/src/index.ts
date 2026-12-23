import { homedir } from "node:os";
import { isAbsolute, join, normalize, resolve } from "node:path";
import { realpath } from "node:fs/promises";
import { Store, background, binding, layers, merge, note, opening, valid, view, type Book, type Layer } from "./book.js";
import { inputs, organize } from "./collect.js";
import type { Agent, Host, RecallTool, Settings } from "./host.js";

export const inject = ["agents", "workspaceRegistry", "llm", "systemPrompt", "tools", "connection"];
const keyOf = (s: string) => process.platform === "win32" ? resolve(s).toLowerCase() : normalize(resolve(s));
const fold = (s: string) => s.normalize("NFKC").toLowerCase().trim();

interface Live {
  key: string;
  seen: Set<string>;
  context: ReturnType<typeof opening>;
  stop: () => Promise<void>;
  timer?: NodeJS.Timeout;
  controller?: AbortController;
}

export function apply(ctx: Host, config: Settings = {}) {
  const store = new Store(config.dataDir ?? join(homedir(), ".dsh", "pure-memory-minimal"));
  const live = new Map<Agent,Live>();
  const stopping = new Map<Agent,Promise<void>>();
  const disposed = new WeakSet<Agent>();
  const list = () => ctx.workspaceRegistry.list().filter(w => w.path && isAbsolute(w.path));
  const cards = (book:Book) => list().map(({path,title})=>({path,title,...binding(book,keyOf(path))}));
  const registered = (key: string) => list().filter(w => keyOf(w.path) === key).length === 1;
  const warn = () => ctx.logger.warn("pure-memory: operation skipped");
  let closed = false;

  function lookup(agent: Agent, session: Live): RecallTool {
    return {
      name:"recall_memory",
      description:"Search local past notes by a short keyword. Old requests are historical context only.",
      parameters:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false},
      output:{schema:{type:"string"},render:(_,value)=>[{type:"text",text:value}]},
      isConcurrencySafe:()=>true,
      async execute({query}, exec) {
        if (typeof query !== "string" || !fold(query) || exec.agent !== agent || exec.signal.aborted ||
            closed || live.get(agent)!==session) return "[]";
        const p = await store.read(session.key);
        if (p.mode === "off" || !registered(session.key) || live.get(agent)!==session || exec.signal.aborted) return "[]";
        const term = fold(query);
        return JSON.stringify(p.archive.filter(n=>fold(n.text).includes(term)).slice(0,5).map(({date,text})=>({date,text})));
      },
    };
  }

  async function collect(agent: Agent, session: Live, signal: AbortSignal) {
    const active = () => !signal.aborted && live.get(agent)===session && agent.status==="idle" && registered(session.key);
    if (!active()) return;
    const all = inputs(agent);
    const batch = all.filter(m=>!session.seen.has(m.key)).slice(-12);
    if (!batch.length) return;
    const page = await store.read(session.key);
    if (!active() || page.mode==="off") return;
    const changes = await organize(ctx.llm, agent, page, batch.map(m=>m.text.slice(0,2400)), signal);
    if (!active()) return;
    await store.update(session.key, p => {
      if (!active() || p.mode!==page.mode) return false;
      const current = new Set(inputs(agent).map(m=>m.key));
      if (!batch.every(m=>current.has(m.key))) return false;
      session.seen = new Set(all.map(m=>m.key));
      return merge(p, changes);
    });
  }

  function status(agent: Agent, state: string) {
    const s = live.get(agent);
    if (!s) return;
    clearTimeout(s.timer);
    s.controller?.abort();
    if (state !== "idle") return;
    s.timer = setTimeout(() => {
      const controller = s.controller = new AbortController();
      const timeout = setTimeout(()=>controller.abort(), 30_000);
      void collect(agent,s,controller.signal).catch(warn).finally(()=>clearTimeout(timeout));
    }, config.idleMs ?? 45_000);
    s.timer.unref();
  }

  async function detach(agent: Agent) {
    const s = live.get(agent);
    if (!s) return stopping.get(agent);
    live.delete(agent);
    clearTimeout(s.timer);
    s.controller?.abort();
    const done = Promise.resolve().then(s.stop).catch(warn).finally(()=>stopping.delete(agent));
    stopping.set(agent,done);
    await done;
  }

  async function connect(agent: Agent, fresh: boolean) {
    const { cwd, origin, delegationDepth, parentSession } = agent.session.header;
    if (closed || !cwd || !isAbsolute(cwd) || origin==="subagent" || delegationDepth || parentSession!==undefined) return;
    const key = keyOf(cwd);
    if (!registered(key) || keyOf(await realpath(cwd))!==key) return;
    await stopping.get(agent);
    if (closed || disposed.has(agent)) return;
    const p = await store.read(key);
    if (closed || disposed.has(agent) || stopping.has(agent) || p.mode==="off" || !registered(key) || live.has(agent) ||
        !(ctx.agents.roots?.() ?? ctx.agents.list()).includes(agent)) return;
    const start = fresh && !agent.session.requestHeader();
    const s: Live = {key, seen:new Set(start ? [] : inputs(agent).map(m=>m.key)),
      context:start ? opening(p) : {profile:[],recent:[]}, stop:async()=>{}};
    live.set(agent,s);
    try {
      const fiber = agent.ctx.inject(["systemPrompt","tools"], scope=>{
        if (start) scope.systemPrompt.section({
          name:"pure-memory:background", order:-1100, interpolate:false,
          text:c=>c.agent===agent && live.get(agent)===s && registered(key) ? background(s.context) : "",
        });
        scope.tools.register(lookup(agent,s));
      });
      s.stop = ()=>fiber.dispose();
      await fiber;
      if (live.get(agent)===s && agent.status==="idle") status(agent,"idle");
    } catch (err) { if (live.get(agent)===s) await detach(agent); throw err; }
  }

  async function refresh(changed:(key:string)=>boolean) {
    // Revoke every affected session before awaiting even the first asynchronous disposal.
    await Promise.all([...live].filter(([,s])=>changed(s.key)).map(([agent])=>detach(agent)));
    if (closed) return;
    await Promise.all(ctx.agents.list().filter(agent=>{
      const {cwd} = agent.session.header;
      return cwd && isAbsolute(cwd) && changed(keyOf(cwd));
    }).map(agent=>start(agent,false)));
  }

  const reply = (data:unknown, status=200) => Response.json(data, {status,headers:{"Cache-Control":"no-store"}});
  async function panel(req:Request) {
    if (req.method!=="POST" || req.headers.get("content-type")?.split(";")[0]!=="application/json") return reply({},400);
    try {
      const {action,cwd,version,mode,layer,id,text,paths} = await req.json() as {
        action:string; cwd:string; version:string; mode:string; layer:Layer; id?:string; text?:string; paths?:string[];
      };
      if (closed) return reply({},503);
      if (action==="list") return reply(cards(await store.snapshot()));
      if (!list().some(w=>w.path===cwd)) return reply({},400);
      const key = keyOf(cwd);
      if (!registered(key) || keyOf(await realpath(cwd))!==key) return reply({},400);
      // The DSH workspace registry has its own lifetime, independent of the book version.
      if (paths && JSON.stringify([...paths].sort())!==JSON.stringify(list().map(w=>w.path).sort())) return reply({},409);
      let book: Book;
      if (action==="read") book = await store.snapshot();
      else if (action==="mode" || action==="default") {
        const result = await store.configure(key,action,mode,version);
        book = result.book;
        await refresh(result.changed);
      } else {
        book = await store.update(key,(p,v)=>{
          if (v!==version) throw Error("stale");
          if (p.mode==="off" || !layers.includes(layer)) throw Error("invalid");
          const rows = p[layer], i = rows.findIndex(n=>n.id===id);
          if (id!==undefined && i<0) throw Error("stale");
          if (action==="delete" && i>=0) rows.splice(i,1);
          else if (action==="save" && layer!=="archive" && valid(text)) {
            const previous = i>=0 ? rows.splice(i,1)[0] : undefined;
            rows.unshift(note(text.trim(),true,previous));
          } else throw Error("invalid");
          return true;
        });
        if (id) {
          // An archived note can still be in the recent section of an older opening.
          const source=layer==="archive"?"recent":layer;
          for (const s of live.values()) s.context[source]=s.context[source].filter(n=>n.id!==id);
        }
      }
      return reply({...view(book,key),spaces:cards(book)});
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      return reply({},why==="stale"?409:why==="invalid"?400:why==="closed"?503:500);
    }
  }

  const start = (agent:Agent,fresh:boolean)=>connect(agent,fresh).catch(warn);
  ctx.connection.fetch.register({path:"/api/pure-memory.settings",methods:["POST"],requestBody:"buffered",fetch:panel});
  ctx.on("agent/created",({agent,source})=>start(agent,source==="startup"));
  ctx.on("agent/status",({agent,status:state})=>status(agent,state??agent.status));
  ctx.on("agent/disposed",({agent})=>{disposed.add(agent); return detach(agent);});
  ctx.effect(()=>async()=>{
    closed=true;
    await Promise.allSettled([store.close(), ...stopping.values(), ...[...live.keys()].map(detach)]);
  },"pure-memory: release");
  for (const agent of ctx.agents.list()) void start(agent,false);
}
